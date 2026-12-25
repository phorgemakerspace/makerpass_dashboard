import { randomBytes, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import nodemailer from 'nodemailer';

const sendScope = 'https://www.googleapis.com/auth/gmail.send';
const emailScope = 'https://www.googleapis.com/auth/userinfo.email';
const random = () => randomBytes(32).toString('base64url');
const hash = value => createHash('sha256').update(value).digest('base64url');
const mime = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' });

// Keep credentials on the persistent data volume, outside database exports.
// .env.* is excluded by Git, Docker build contexts and the Vite dev server.
function credentialPath() {
	const db = process.env.DB_PATH || './makerpass.db';
	return join(dirname(db), '.env.gmail-' + basename(db) + '.json');
}

function credentials() {
	try {
		const config = JSON.parse(readFileSync(credentialPath(), 'utf8'));
		if (config.email && config.refresh_token && config.client_id && config.client_secret) return config;
		throw new Error('Incomplete Gmail configuration');
	} catch (error) {
		if (error.code === 'ENOENT') return null;
		throw error;
	}
}

export function gmailSettings() {
	const origin = process.env.ORIGIN;
	const redirectUri = origin && /^https:\/\/[^/]+$/.test(origin) ? origin + '/gmail-callback.html' : null;
	try {
		const config = credentials();
		return {
			redirectUri, mailbox: config?.email || null,
			sender: config?.from?.address || config?.email || null, senderName: config?.from?.name || ''
		};
	} catch {
		return { redirectUri, sender: null, error: true };
	}
}

// One in-flight connection per server. Keep unapproved secrets in memory only.
let pending;
let expiration;
let generation = 0;
function clearFlow() {
	clearTimeout(expiration);
	pending = null;
	generation++;
}
export function startGmail(data, session) {
	const client_id = String(data.get('client_id') || '').trim();
	const client_secret = String(data.get('client_secret') || '').trim();
	const redirect_uri = gmailSettings().redirectUri;
	if (!session || !redirect_uri || !/^[a-z0-9-]{1,200}\.apps\.googleusercontent\.com$/i.test(client_id)
		|| !client_secret || client_secret.length > 512) return null;
	const state = random();
	const code_verifier = random();
	clearFlow();
	pending = { session: hash(session), state, client_id, client_secret, redirect_uri, code_verifier };
	expiration = setTimeout(clearFlow, 600000).unref();
	const params = new URLSearchParams({
		client_id, redirect_uri, state, response_type: 'code', access_type: 'offline', prompt: 'consent',
		scope: emailScope + ' ' + sendScope, code_challenge_method: 'S256', code_challenge: hash(code_verifier)
	});
	return 'https://accounts.google.com/o/oauth2/v2/auth?' + params;
}

async function google(url, options) {
	const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000) });
	if (!response.ok) throw new Error('Google request failed');
	return response.json();
}

function token(fields) {
	return google('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams(fields) });
}

export async function finishGmail(data, session) {
	if (!pending || !session || pending.session !== hash(session) || pending.state !== data.get('state')) return false;
	const flow = pending;
	clearFlow();
	const attempt = generation;
	const code = data.get('code');
	if (!code) return false;
	const { client_id, client_secret, redirect_uri, code_verifier } = flow;
	const result = await token({ client_id, client_secret, redirect_uri, code_verifier, code, grant_type: 'authorization_code' });
	if (!result.refresh_token || !result.access_token || !result.scope?.split(' ').includes(sendScope)) return false;
	const profile = await google('https://www.googleapis.com/oauth2/v2/userinfo', {
		headers: { Authorization: 'Bearer ' + result.access_token }
	});
	if (generation !== attempt || !profile.verified_email || !profile.email) return false;
	const config = { client_id, client_secret, refresh_token: result.refresh_token, email: profile.email };
	// Preserve sender preferences only when reauthorizing the same mailbox.
	const saved = gmailSettings();
	if (saved.mailbox === profile.email) config.from = { address: saved.sender, name: saved.senderName };
	saveCredentials(config);
	return true;
}

function saveCredentials(config) {
	const path = credentialPath();
	const temp = path + '.' + random();
	try {
		writeFileSync(temp, JSON.stringify(config), { flag: 'wx', mode: 0o600 });
		renameSync(temp, path);
	} finally {
		rmSync(temp, { force: true });
	}
}

// Gmail's send-only permission doesn't allow reading the account's aliases.
// Staff must verify the alias in Gmail before selecting it here.
export function setGmailSender(mailbox, address, name) {
	const config = credentials();
	if (!config || config.email !== mailbox) return false;
	if (typeof address !== 'string' || typeof name !== 'string' ||
		address.length > 254 || name.length > 100 || /[\x00-\x1f\x7f]/.test(address + name)) return false;
	address = address.trim() || config.email;
	if (!/^[a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(address)) return false;
	saveCredentials({ ...config, from: { address, name: name.trim() } });
	return true;
}

export function disconnectGmail() {
	clearFlow();
	rmSync(credentialPath(), { force: true });
}

export async function sendGmail(message) {
	const { email, from, client_id, client_secret, refresh_token } = credentials();
	const result = await token({ client_id, client_secret, refresh_token, grant_type: 'refresh_token' });
	if (!result.access_token) throw new Error('Gmail authorization failed');
	const mail = await mime.sendMail({
		...message, from: from || { address: email, name: '' },
		replyTo: from && from.address !== email ? from : undefined
	});
	return google('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
		method: 'POST',
		headers: { Authorization: 'Bearer ' + result.access_token, 'Content-Type': 'application/json' },
		body: JSON.stringify({ raw: mail.message.toString('base64url') })
	});
}
