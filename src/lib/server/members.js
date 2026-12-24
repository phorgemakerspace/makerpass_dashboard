import { queueWelcome } from './welcome.js';
import { fail } from '@sveltejs/kit';
import { getDb, unassignedCard, userDb, permissionDb } from '../database.js';
import { validateRfid, validateEmail } from '../auth.js';
import { hasCard } from '../membership.js';

export function logActivity(id, action, details, requestId = null) {
	return getDb().prepare(`
		INSERT INTO member_activity (user_id, action, details, request_id) VALUES (?, ?, ?, ?)
	`).run(id, action, details, requestId);
}

export function saveMember(data, id = null) {
	const db = getDb();
	const previous = id === null ? null : userDb.getById(id);
	if (id !== null && !previous) return fail(404, { error: 'Member not found' });
	const name = String(data.get('name') || '').trim();
	const email = String(data.get('email') || '').trim();
	const card = String(data.get('rfid') || '').trim().toUpperCase();
	if (!name || !validateEmail(email)) return fail(400, { error: 'Enter a name and valid email address.' });
	if (card && !validateRfid(card)) return fail(400, { error: 'RFID must be exactly 8 hexadecimal characters.' });
	const rfid = card || (previous && !hasCard(previous) ? previous.rfid : unassignedCard());
	const enabled = data.has('enabled') ? Number(data.get('enabled') === 'true') : previous?.enabled ?? 1;
	const address = data.has('address') ? String(data.get('address')).trim() : previous?.address;
	const resources = new Set(data.getAll('resource_permissions').map(Number));
	try {
		return db.transaction(() => {
			if (db.prepare('SELECT 1 FROM users WHERE email = ? COLLATE NOCASE AND id != ?').get(email, id ?? 0)) {
				return fail(400, { error: 'A member already uses that email. Check archived members too.' });
			}
			if (card && db.prepare('SELECT 1 FROM users WHERE rfid = ? COLLATE NOCASE AND id != ?').get(card, id ?? 0)) {
				return fail(400, { error: 'This card is already assigned to another member.' });
			}
			if (previous) {
				db.prepare(`UPDATE users SET name=?, email=?, rfid=?, enabled=?, address=?, updated_at=CURRENT_TIMESTAMP
					WHERE id=?`).run(name, email, rfid, enabled, address || null, id);
				db.prepare('DELETE FROM user_resources WHERE user_id = ?').run(id);
			} else {
				id = userDb.create({ name, email, rfid }).lastInsertRowid;
				queueWelcome(id, process.env.ORIGIN);
			}
			for (const resource of resources) permissionDb.grant(id, resource);
			logActivity(id, previous ? 'Member updated' : 'Member added',
				`${enabled ? 'Local access enabled' : 'Local access on hold'} · ${resources.size} permission${resources.size === 1 ? '' : 's'}`);
			return { success: true, message: 'Member saved.', id };
		}).immediate();
	} catch (error) {
		if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return fail(400, { error: 'RFID or email is already assigned.' });
		if (error.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') return fail(400, { error: 'Resource unavailable. Refresh and try again.' });
		throw error;
	}
}
