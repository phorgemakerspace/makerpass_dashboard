import { createHash, randomBytes } from 'node:crypto';
import { getDb, hashPassword, verifyPassword } from '../database.js';
import { startSession, portalLifetime } from './portal.js';

const hash = value => createHash('sha256').update(value).digest('hex');

export function hasPassword(id) {
	return !!getDb().prepare('SELECT 1 FROM member_credentials WHERE member_id=?').get(id);
}

// Store only the digest. A replacement link immediately invalidates the previous one.
export function setupLink(id, origin) {
	const db = getDb();
	const token = randomBytes(32).toString('hex');
	const result = db.prepare(`INSERT OR REPLACE INTO account_invites(member_id,digest,email,expires)
		SELECT id,?,email,unixepoch()+86400 FROM users WHERE id=? AND archived_at IS NULL
		AND NOT EXISTS (SELECT 1 FROM member_credentials WHERE member_id=users.id)`).run(hash(token),id);
	return result.changes ? origin + '/account/setup/' + token : null;
}

export function pendingInvite(token) {
	if (!/^[a-f0-9]{64}$/.test(token)) return null;
	return getDb().prepare(`SELECT u.id,u.email FROM account_invites i JOIN users u ON u.id=i.member_id
		WHERE digest=? AND expires>unixepoch() AND i.email=u.email COLLATE NOCASE AND u.archived_at IS NULL
		AND NOT EXISTS (SELECT 1 FROM member_credentials WHERE member_id=u.id)`).get(hash(token));
}

export function passwordError(form) {
	const password = form.get('password');
	if (typeof password !== 'string' || password.length < 12 || password.length > 256)
		return 'Use a password with 12 to 256 characters.';
	if (password !== form.get('confirm')) return 'Passwords do not match.';
}

function replacePassword(member, encoded) {
	const db = getDb();
	db.prepare('INSERT OR REPLACE INTO member_credentials(member_id,password_hash) VALUES (?,?)').run(member.id,encoded);
	db.prepare('DELETE FROM account_invites WHERE member_id=?').run(member.id);
	db.prepare('DELETE FROM portal_codes WHERE email=?').run(member.email);
	db.prepare('DELETE FROM portal_sessions WHERE member_id=? OR email=?').run(member.id,member.email);
	db.prepare("INSERT INTO member_activity(user_id,action,details) VALUES(?,'Password set','Member account')").run(member.id);
	return startSession(member.email.toLowerCase(),member.id);
}

export async function activate(token, password) {
	if (!pendingInvite(token)) return null;
	const encoded = await hashPassword(password);
	// Check again under the write lock after the asynchronous password hash.
	return getDb().transaction(() => {
		const member = pendingInvite(token);
		return member ? replacePassword(member,encoded) : null;
	}).immediate();
}

function allowAttempt(email, ip) {
	const db = getDb();
	const inbox = hash('login-email-' + email);
	const address = hash('login-ip-' + ip);
	return db.transaction(() => {
		db.prepare('DELETE FROM mail_requests WHERE sent < unixepoch()-600').run();
		const count = db.prepare('SELECT COUNT(*) n FROM mail_requests WHERE origin=?');
		if (count.get(inbox).n >= 10 || count.get(address).n >= 40) return false;
		db.prepare('INSERT INTO mail_requests VALUES (?,unixepoch()),(?,unixepoch())').run(inbox,address);
		return true;
	}).immediate();
}

export async function passwordLogin(email,password,ip) {
	if (!email || email.length > 254 || !password || password.length > 256 || !allowAttempt(email,ip)) return null;
	const db = getDb();
	const query = db.prepare(`SELECT u.id,c.password_hash FROM users u JOIN member_credentials c ON c.member_id=u.id
		WHERE u.email=? COLLATE NOCASE AND u.archived_at IS NULL`);
	const member = query.get(email);
	// Perform the same password work for unknown accounts.
	const dummy = 'scrypt$' + '0'.repeat(32) + '$' + '0'.repeat(128);
	if (!await verifyPassword(password,member?.password_hash || dummy) || !member) return null;
	return db.transaction(() => {
		const current = query.get(email);
		if (current?.id !== member.id || current.password_hash !== member.password_hash) return null;
		db.prepare('DELETE FROM mail_requests WHERE origin=?').run(hash('login-email-' + email));
		return startSession(email,member.id);
	}).immediate();
}

// Account recovery uses an existing one-time code. Only a freshly verified
// session can change a password, and all previous sessions are revoked.
export async function changePassword(portal, password) {
	const encoded = await hashPassword(password);
	const db = getDb();
	return db.transaction(() => {
		const member = db.prepare(`SELECT u.id,u.email FROM portal_sessions p JOIN users u ON u.id=p.member_id
			WHERE p.digest=? AND p.email=u.email COLLATE NOCASE AND u.archived_at IS NULL
			AND p.expires>unixepoch()+?`).get(hash(portal || ''),portalLifetime - 600);
		return member ? replacePassword(member,encoded) : null;
	}).immediate();
}
