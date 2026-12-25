import { randomBytes } from 'node:crypto';
import { getDb } from '../database.js';
import { EventProblem } from './events.js';

export function setConsent(email, enabled, source) {
	email = email.trim().toLowerCase();
	if ((enabled && email.length > 254) || !/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(email))
		throw new EventProblem('Enter one valid email address.');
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

// Consent belongs to the address. Guest opt-ins are included and a membership
// change never subscribes a new address. Never export unsubscribe tokens.
const recipients = 'FROM subscriptions WHERE enabled=1';

export function notificationCount() {
	return getDb().prepare('SELECT COUNT(*) ' + recipients).pluck().get();
}

export function notificationEmails(limit = -1, offset = 0) {
	return getDb().prepare('SELECT email ' + recipients + ' ORDER BY email LIMIT ? OFFSET ?').pluck().all(limit,offset);
}

// Invalidate a multi-page export if consent changes between requests.
export function notificationPage(cursor = null) {
	const db = getDb();
	return db.transaction(() => {
		const version = db.prepare('SELECT coalesce(max(id),0) FROM consent_history').pluck().get();
		const offset = cursor === null ? 0 : Number(cursor.split('.')[1]);
		if (cursor !== null && (!Number.isSafeInteger(offset) || offset < 0 || cursor !== version + '.' + offset)) return null;
		const total = notificationCount();
		const emails = notificationEmails(200,offset);
		const next = offset + emails.length;
		return { emails, total, nextCursor: next < total ? version + '.' + next : null };
	})();
}
