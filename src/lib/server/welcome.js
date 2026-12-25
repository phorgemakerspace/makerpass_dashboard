import { setupLink } from './accounts.js';
import { createHash } from 'node:crypto';
import { getDb, userDb } from '../database.js';
import { deliver, mailReady } from './mail.js';
import { EventProblem } from './events.js';

export function template() {
	return getDb().prepare('SELECT * FROM welcome_template WHERE id=1').get();
}

export function saveWelcome(data) {
	const subject = String(data.get('subject') || '').trim();
	const body = String(data.get('body') || '').trim();
	const automatic = Number(data.get('automatic') === 'on');
	if (!subject || /[\r\n]/.test(subject) || subject.length > 160 || !body || body.length > 30000)
		throw new EventProblem('Enter a valid subject and welcome message.');
	if (automatic && !mailReady() && !template().automatic) throw new EventProblem('Configure email first.');
	getDb().prepare('UPDATE welcome_template SET subject=?,body=?,automatic=? WHERE id=1').run(subject,body,automatic);
}

export function preview(member, origin) {
	const saved = template();
	const fields = { name: member.name.replace(/[\r\n]+/g, ' '), account: origin + '/account', events: origin + '/community' };
	const fill = text => text.replace(/{{(name|account|events)}}/g, (_, key) => fields[key]);
	const message = { email: member.email, subject: fill(saved.subject), body: fill(saved.body) };
	return { ...message, key: createHash('sha256').update(JSON.stringify(message)).digest('hex') };
}

export function welcomeStatus(id) {
	return getDb().prepare('SELECT status,updated_at,email FROM welcomes WHERE member_id=?').get(id);
}

export function queueWelcome(id, origin, mode = 'automatic', key = '') {
	const db = getDb();
	return db.transaction(() => {
		const auto = mode === 'automatic' || mode === 'stripe';
		if (auto && (!mailReady() || welcomeStatus(id))) return;
		if (mode === 'automatic' && !template().automatic) return;
		const member = userDb.getById(id);
		if (!member || member.archived_at) throw new EventProblem('Member unavailable.');
		const message = preview(member, origin);
		if (!auto && (message.key !== key || !['manual','send'].includes(mode))) throw new EventProblem('Refresh and check the latest message.');
		if (mode === 'send' && !mailReady()) throw new EventProblem('Email is unavailable.');
		const status = mode === 'manual' ? 'manual' : 'queued';
		const result = db.prepare(`INSERT INTO welcomes(member_id,email,subject,body,status) VALUES (?,?,?,?,?)
			ON CONFLICT(member_id) DO UPDATE SET email=excluded.email, subject=excluded.subject, body=excluded.body,
			status=excluded.status, updated_at=CURRENT_TIMESTAMP WHERE welcomes.status IN ('failed','skipped')`)
			.run(id,message.email,message.subject,message.body,status);
		if (!result.changes && !auto) throw new EventProblem('Welcome already queued or recorded.');
	}).immediate();
}

export function welcomeWithSetup(memberId, body, origin) {
	const link = setupLink(memberId,origin);
	const instructions = 'Create your account and choose a password (one use, expires in 24 hours)';
	return link ? { link, body: body + '\n\n' + instructions + '\n' + link } : { body };
}

export async function processWelcomes(send = deliver, batch = 10) {
	const db = getDb();
	for (let i=0; i<batch; i++) {
		const job = db.prepare(`UPDATE welcomes SET status='sending' WHERE member_id=(
			SELECT member_id FROM welcomes WHERE status='queued' ORDER BY member_id LIMIT 1) RETURNING *`).get();
		if (!job) return;
		const member = userDb.getById(job.member_id);
		let status = 'skipped';
		if (member && !member.archived_at && member.email === job.email) {
			try {
				const message = welcomeWithSetup(member.id,job.body,process.env.ORIGIN);
				await send(job.email,job.subject,message.body);
				status = 'sent';
			} catch { status = 'failed'; }
		}
		db.prepare('UPDATE welcomes SET status=?,updated_at=CURRENT_TIMESTAMP WHERE member_id=?').run(status,job.member_id);
	}
}
