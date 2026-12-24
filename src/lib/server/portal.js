import { createHash, randomBytes, randomInt } from 'node:crypto';
import { getDb } from '../database.js';
import { deliver } from './mail.js';

const hash = value => createHash('sha256').update(value).digest('hex');
const now = () => Math.floor(Date.now() / 1000);

export function allowGuest(ip) {
	const db = getDb();
	const key = hash('guest-' + ip);
	return db.transaction(() => {
		db.prepare('DELETE FROM mail_requests WHERE sent < ?').run(now()-600);
		if (db.prepare('SELECT COUNT(*) n FROM mail_requests WHERE origin=?').get(key).n >= 20) return false;
		db.prepare('INSERT INTO mail_requests VALUES (?,?)').run(key, now());
		return true;
	}).immediate();
}

export async function requestCode(email, ip, send = deliver) {
	const db = getDb();
	const time = now();
	const origin = hash(ip);
	const code = String(randomInt(10000000, 100000000));
	const allowed = db.transaction(() => {
		db.prepare('DELETE FROM mail_requests WHERE sent < ?').run(time - 600);
		db.prepare('DELETE FROM portal_codes WHERE expires <= ?').run(time);
		if (db.prepare('SELECT COUNT(*) AS n FROM mail_requests WHERE origin=?').get(origin).n >= 20 ||
			db.prepare('SELECT 1 FROM portal_codes WHERE email=? AND sent > ?').get(email, time - 60)) return false;
		db.prepare('INSERT INTO mail_requests VALUES (?,?)').run(origin, time);
		db.prepare('INSERT OR REPLACE INTO portal_codes(email,digest,expires,sent) VALUES (?,?,?,?)')
			.run(email, hash(email + code), time + 600, time);
		return true;
	}).immediate();
	if (allowed) await send(email, 'MakerPass sign-in code', 'Your code is ' + code + '. It expires in 10 minutes. Never share it.');
}

export function verifyCode(email, code) {
	const db = getDb();
	return db.transaction(() => {
		const row = db.prepare(`UPDATE portal_codes SET attempts=attempts+1 WHERE email=? AND attempts<5 AND expires>?
			RETURNING digest`).get(email, now());
		if (!row || row.digest !== hash(email + code)) return null;
		db.prepare('DELETE FROM portal_codes WHERE email=?').run(email);
		const matches = db.prepare('SELECT id FROM users WHERE email=? COLLATE NOCASE AND archived_at IS NULL').all(email);
		return startSession(email, matches.length === 1 ? matches[0].id : null);
	}).immediate();
}

export const portalLifetime = 86400;

export function startSession(email, memberId) {
	const db = getDb();
	const token = randomBytes(32).toString('hex');
	db.prepare('DELETE FROM portal_sessions WHERE expires<=?').run(now());
	db.prepare('INSERT INTO portal_sessions VALUES (?,?,?,?)').run(hash(token),email,memberId,now()+portalLifetime);
	return token;
}

export function setPortalCookie(cookies, url, token) {
	cookies.set('portal', token, { path: '/', sameSite: 'lax', secure: url.protocol === 'https:', httpOnly: true, maxAge: portalLifetime });
}

export function portalSession(cookies) {
	const token = cookies.get('portal');
	if (!token) return null;
	const db = getDb();
	const session = db.prepare('SELECT email,member_id FROM portal_sessions WHERE digest=? AND expires>?').get(hash(token), now());
	if (!session) return null;
	// Never let an old session follow an email reassignment or gain new privileges.
	const member = db.prepare(`SELECT * FROM users WHERE id=? AND email=? COLLATE NOCASE AND archived_at IS NULL`)
		.get(session.member_id, session.email);
	if (session.member_id && !member) return null;
	return { email: session.email, member };
}

export function signOut(cookies) {
	getDb().prepare('DELETE FROM portal_sessions WHERE digest=?').run(hash(cookies.get('portal') || ''));
	cookies.delete('portal', { path: '/' });
}
