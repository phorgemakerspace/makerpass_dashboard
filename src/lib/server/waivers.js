import { agreement } from '../waiver-text.js';
import { DateTime } from 'luxon';
import { getDb, adminDb, userDb } from '../database.js';
import { logActivity } from './members.js';
import { EventProblem } from './events.js';

export const today = () => DateTime.now().setZone(adminDb.getTimezone()).toISODate();
export function published() {
	return getDb().prepare('SELECT * FROM waivers WHERE retired_at IS NULL ORDER BY required DESC, id DESC').all();
}
export function publish(data) {
	const title = String(data.get('title') || '').trim();
	const body = String(data.get('body') || '').trim();
	const required = Number(data.get('required') === 'on');
	const previous = Number(data.get('previous'));
	if (!title || title.length > 160 || !body || body.length > 60000 || !Number.isSafeInteger(previous))
		throw new EventProblem('Enter a title and the full waiver text.');
	const db = getDb();
	return db.transaction(() => {
		const prior = previous && db.prepare('UPDATE waivers SET retired_at=CURRENT_TIMESTAMP WHERE id=? AND retired_at IS NULL RETURNING revision').get(previous);
		if (previous && !prior) throw new EventProblem('This version has changed. Refresh to review it.');
		return db.prepare('INSERT INTO waivers(title,body,required,revision) VALUES(?,?,?,?)')
			.run(title, body, required, (prior?.revision || 0) + 1).lastInsertRowid;
	}).immediate();
}

export function waiverHistory(id, staff = false) {
	const records = getDb().prepare(`SELECT w.title,w.body,w.revision,w.retired_at,r.id,r.waiver_id,r.method,
		r.signer,r.signed_on,r.statement,r.account_email,r.recorded_at,r.voided_at ${staff ? ',r.reference,r.file_type' : ''}
		FROM waiver_records r JOIN waivers w ON w.id=r.waiver_id WHERE member_id=? ORDER BY r.id DESC`).all(id);
	const pending = published().filter(w => !records.some(r => r.waiver_id === w.id && !r.voided_at));
	return { records, pending };
}

export async function attachment(file) {
	if (!file?.size) return null;
	if (file.size > 5 * 1024 * 1024) throw new EventProblem('Choose a file up to 5 MB.');
	const content = Buffer.from(await file.arrayBuffer());
	const types = { pdf: '255044462d', jpg: 'ffd8ff', png: '89504e470d0a1a0a' };
	const type = Object.keys(types).find(key => content.subarray(0,8).toString('hex').startsWith(types[key]));
	if (!type) throw new EventProblem('Choose a PDF, PNG or JPEG file.');
	return { type, content };
}

export function completeWaiver(memberId, form, external = false, file = null) {
	const db = getDb();
	return db.transaction(() => {
		const member = userDb.getById(memberId);
		const waiver = db.prepare('SELECT * FROM waivers WHERE id=? AND retired_at IS NULL').get(Number(form.get('waiver')));
		if (!member || member.archived_at || !waiver || form.get('agree') !== 'yes')
			throw new EventProblem('Review the current waiver and confirm before continuing.');
		const signer = String(form.get('signer') || '').trim();
		const date = external ? String(form.get('date')) : today();
		const reference = external ? String(form.get('reference') || '').trim() : '';
		if (!signer || signer.length > 160 || reference.length > 500 ||
			(external && (!file && !reference || DateTime.fromISO(date).toISODate() !== date || date > today())))
			throw new EventProblem('Provide the signer, a valid signature date, and a file or record location for external waivers.');
		const result = db.prepare(`INSERT INTO waiver_records(waiver_id,member_id,method,signer,signed_on,reference,content,file_type,statement,account_email)
			VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`).run(waiver.id,memberId,external ? 'External' : 'Electronic',
				signer,date,reference,file?.content ?? null,file?.type ?? null, external ? null : agreement, external ? null : member.email);
		if (!result.changes) throw new EventProblem('Completion already recorded.');
		logActivity(memberId, external ? 'Staff verified external waiver' : 'Waiver signed electronically',
			waiver.title + ' · v' + waiver.revision + ' · ' + signer);
		return result.lastInsertRowid;
	}).immediate();
}

export function voidWaiver(memberId, recordId) {
	const db = getDb();
	db.transaction(() => {
		const result = db.prepare('UPDATE waiver_records SET voided_at=CURRENT_TIMESTAMP WHERE id=? AND member_id=? AND voided_at IS NULL')
			.run(recordId,memberId);
		if (!result.changes) throw new EventProblem('Record unavailable.');
		logActivity(memberId, 'Waiver completion voided', 'Record ' + recordId);
	}).immediate();
}
