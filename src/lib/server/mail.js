import nodemailer from 'nodemailer';
import { createHash, randomBytes } from 'node:crypto';
import { adminDb, getDb } from '../database.js';
import { formatDateTimeShort } from '../utils/datetime.js';

export function mailReady() {
	return Boolean(process.env.SMTP_URL && process.env.MAIL_FROM && process.env.ORIGIN);
}

let transport;
export async function deliver(email, subject, text, headers = {}) {
	if (!mailReady()) throw new Error('Mail delivery is not configured.');
	if (!/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(email) || /[\r\n]/.test(subject)) throw new Error('Invalid mail fields.');
	transport ??= nodemailer.createTransport(process.env.SMTP_URL);
	return transport.sendMail({
		from: process.env.MAIL_FROM, to: { address: email, name: '' }, subject, text, headers,
		disableFileAccess: true, disableUrlAccess: true
	});
}

export async function sendTicket(ticket, event) {
	const when = formatDateTimeShort(event.starts_at, adminDb.getTimezone());
	return deliver(ticket.email, 'Your MakerPass ticket', [
		event.title, when + ' ' + adminDb.getTimezone(), event.location, '',
		'Open your pass and show the QR code at check-in.', process.env.ORIGIN + '/pass/' + ticket.code
	].join('\n'));
}

export function setConsent(email, enabled, source) {
	const db = getDb();
	db.transaction(() => {
		const changed = db.prepare(`INSERT INTO subscriptions (email,token,enabled) VALUES (?,?,?)
			ON CONFLICT(email) DO UPDATE SET enabled=excluded.enabled, updated_at=CURRENT_TIMESTAMP,
				token=CASE WHEN excluded.enabled THEN excluded.token ELSE token END
			WHERE enabled != excluded.enabled`).run(email, randomBytes(24).toString('hex'), Number(enabled));
		if (changed.changes) db.prepare('INSERT INTO consent_history(email,enabled,source) VALUES (?,?,?)')
			.run(email, Number(enabled), source);
	})();
}

export function previewKey(campaign, recipients) {
	return createHash('sha256').update(JSON.stringify([campaign.subject, campaign.body,
		recipients.map(r => r.token)])).digest('hex');
}

export function queueCampaign(id, key) {
	const db = getDb();
	return db.transaction(() => {
		const draft = db.prepare('SELECT subject,body FROM newsletters WHERE id=? AND sent_at IS NULL').get(id);
		const audience = db.prepare('SELECT token FROM subscriptions WHERE enabled=1 ORDER BY email').all();
		if (!draft || !audience.length || key !== previewKey(draft, audience)) return null;
		if (!db.prepare('UPDATE newsletters SET sent_at=CURRENT_TIMESTAMP WHERE id=? AND sent_at IS NULL').run(id).changes) return null;
		return db.prepare(`INSERT INTO deliveries(campaign_id,email) SELECT ?,email FROM subscriptions WHERE enabled=1`).run(id).changes;
	}).immediate();
}

// Claim each message once. An uncertain SMTP outcome stays visible for
// review instead of resending the whole campaign on restart.
export async function processMail(send = deliver, batch = 20) {
	const db = getDb();
	for (let i = 0; i < batch; i++) {
		const job = db.prepare(`UPDATE deliveries SET status='sending' WHERE id=(
			SELECT id FROM deliveries WHERE status='queued' ORDER BY id LIMIT 1
		) RETURNING *`).get();
		if (!job) return;
		const sub = db.prepare('SELECT token FROM subscriptions WHERE email=? AND enabled=1').get(job.email);
		let status = 'skipped';
		if (sub) {
			const campaign = db.prepare('SELECT * FROM newsletters WHERE id=?').get(job.campaign_id);
			const url = process.env.ORIGIN + '/unsubscribe/' + sub.token;
			try {
				await send(job.email, campaign.subject, campaign.body + '\n\nUnsubscribe from MakerPass newsletters\n' + url, {
					'List-Unsubscribe': '<' + url + '>'
				});
				status = 'sent';
			} catch {
				status = 'failed';
			}
		}
		db.prepare('UPDATE deliveries SET status=? WHERE id=?').run(status, job.id);
	}
}
