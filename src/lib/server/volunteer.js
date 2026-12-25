import { createHash, randomBytes } from 'node:crypto';
import { adminDb, getDb } from '../database.js';
import { checkIn, EventProblem, getEvent } from './events.js';

const digest = value => createHash('sha256').update(value).digest('hex');
const open = (event, now) => event && ['published', 'closed'].includes(event.status) && now < event.ends_at;

export function scannerLinks(eventId) {
	return getDb().prepare(`SELECT id, label, expires_at FROM event_scanners
		WHERE event_id=? AND revoked_at IS NULL AND expires_at>? ORDER BY id DESC`)
		.all(eventId, new Date().toISOString());
}

export function createScanner(eventId, label) {
	const event = getEvent(eventId);
	if (!open(event, new Date().toISOString())) throw new EventProblem('Check-in is unavailable for this event.');
	label = String(label || '').trim();
	if (!label || label.length > 60) throw new EventProblem('Enter a volunteer name or station label.');
	const token = randomBytes(32).toString('hex');
	const { lastInsertRowid: id } = getDb().prepare(`INSERT INTO event_scanners
		(event_id,label,digest,expires_at) VALUES (?,?,?,?)`).run(eventId, label, digest(token), event.ends_at);
	return { id, token };
}

export function revokeScanner(eventId, id) {
	const result = getDb().prepare(`UPDATE event_scanners SET revoked_at=CURRENT_TIMESTAMP
		WHERE id=? AND event_id=? AND revoked_at IS NULL`).run(id, eventId);
	if (!result.changes) throw new EventProblem('Scanner link unavailable.');
}

// The credential selects the event. Never accept a client-supplied event, source or undo flag.
export function volunteerCheckIn(token, code = null) {
	if (!/^[a-f0-9]{64}$/.test(token)) return null;
	const db = getDb();
	const run = db.transaction(() => {
		const now = new Date().toISOString();
		const link = db.prepare(`SELECT id,event_id FROM event_scanners
			WHERE digest=? AND revoked_at IS NULL AND expires_at>?`).get(digest(token), now);
		if (!link) return null;
		const event = getEvent(link.event_id);
		if (!open(event, now)) return null;
		const result = {
			title: event.title, starts_at: event.starts_at, location: event.location, timezone: adminDb.getTimezone(),
			attended: event.attended, booked: event.booked
		};
		if (code !== null) {
			if (typeof code !== 'string' || !/^(makerpass:)?[a-f0-9]{32}$/i.test(code.trim()))
				throw new EventProblem('Enter the code printed under the ticket QR.');
			result.name = checkIn(event.id, code, 'volunteer-' + link.id);
			result.attended++;
		}
		return result;
	});
	return code === null ? run() : run.immediate();
}
