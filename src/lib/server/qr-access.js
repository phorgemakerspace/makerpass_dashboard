import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { getDb, logDb, resourceDb, userDb } from '../database.js';
import { phoneDecision } from '../access.js';

const digest = value => createHash('sha256').update(value).digest('hex');
const reject = error => ({ error });
const expired = 'This code has expired or was already used. Scan the current display.';
const offline = 'Controller offline. Check the controller and contact staff.';
const unconfirmed = 'Controller did not confirm. Check the equipment locally and contact staff.';

// Only direct browser scans and MakerPass navigations (including login) can
// carry a code forward. Ignore speculative requests and embedded documents.
export function acceptsScan(headers, isDataRequest) {
	const site = headers.get('sec-fetch-site');
	const destination = headers.get('sec-fetch-dest');
	if (/prefetch|prerender/i.test([headers.get('purpose'),headers.get('sec-purpose')].join(' '))) return false;
	if (isDataRequest) return site === 'same-origin' && destination === 'empty';
	return (site === 'none' || site === 'same-origin') && destination === 'document';
}

export function displayOrigin() {
	try {
		const url = new URL(process.env.ORIGIN);
		if (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname))) return url.origin;
	} catch { /* A trusted absolute origin is required to build the phone URL. */ }
	return null;
}

export function pairController(key) {
	const resource = resourceDb.getByResourceId(key);
	if (!resource?.qr_access || qrAccess.busy(key) || (qrAccess.online(key) && logDb.getActiveSession(resource.id))) return null;
	const secret = randomBytes(32).toString('hex');
	getDb().prepare('INSERT OR REPLACE INTO qr_controllers(resource_id,digest) VALUES(?,?)').run(resource.id,digest(secret));
	qrAccess.disconnect(key);
	return secret;
}

function audit(resource, user, success, reason) {
	logDb.create({ resource_id:resource.id, user_id:user.id, user_name:user.name, access_method:method(resource), success, reason });
}

const send = (ws, data) => ws.send(JSON.stringify(data));
const method = r => r.static_access ? 'static_qr' : 'qr';
const activeSession = r => r.type === 'machine' ? logDb.getActiveSession(r.id) : null;

// Only a live, authenticated socket can hold a challenge or acknowledge a command.
// The production adapter and the websocket server share a single Node process.
export class QrAccess {
	devices = new Map();

	online(key) { return this.devices.get(key)?.ws.readyState === 1; }
	busy(key) { return !!this.devices.get(key)?.pending; }

	connect(ws, { resource_id:key, controller_key:secret }) {
		const origin = displayOrigin();
		const r = typeof key === 'string' && resourceDb.getByResourceId(key);
		if (!origin || !r?.qr_access || ws.qrKey ||
			typeof secret !== 'string' || !/^[0-9a-f]{64}$/.test(secret) ||
			!getDb().prepare('SELECT 1 FROM qr_controllers WHERE resource_id=? AND digest=?').get(r.id,digest(secret))) {
			send(ws,{type:'auth_error',message:origin ? 'Invalid controller' : 'Configure HTTPS ORIGIN'});
			return;
		}
		this.disconnect(key);
		const device = { ws, key, id:r.id, origin, challenges:new Map(), lastSeen:Date.now() };
		ws.qrKey = key;
		this.devices.set(key,device);
		ws.on('close',() => { if (this.devices.get(key) === device) this.disconnect(key); });
		ws.on('pong',() => device.lastSeen = Date.now());
		device.heartbeat = setInterval(() => {
			if (!this.online(key) || Date.now()-device.lastSeen > 25000) this.disconnect(key);
			else ws.ping();
		},10000);
		device.heartbeat.unref();
		resourceDb.updateConnectionStatus(key,'online');
		send(ws,{type:'qr_ready', resource_id:key, name:r.name, kind:r.type});
		this.refresh(key);
	}

	disconnect(key) {
		const device = this.devices.get(key);
		if (!device) return;
		this.devices.delete(key);
		clearTimeout(device.rotate);
		clearInterval(device.heartbeat);
		if (device.pending) this.finish(device,false,unconfirmed);
		resourceDb.updateConnectionStatus(key,'offline');
		device.ws.terminate();
	}

	refresh(key) {
		const device = this.devices.get(key);
		if (!device || device.pending) return;
		clearTimeout(device.rotate);
		device.code = null;
		device.challenges.clear();
		const r = resourceDb.getByResourceId(key);
		if (!this.online(key) || !r?.qr_access || r.id !== device.id) return this.disconnect(key);
		const active = activeSession(r);
		if (active) return send(device.ws,{type:'qr_active',session_id:active.id,started_at:active.session_start});
		if (!r.enabled) return send(device.ws,{type:'qr_disabled'});
		if (r.static_access) return send(device.ws,{type:'qr_static'});
		device.expires = Date.now()+30000;
		device.code = randomBytes(24).toString('base64url');
		device.rotate = setTimeout(() => this.refresh(key),30000);
		device.rotate.unref();
		send(device.ws,{type:'qr_code',url:device.origin+'/use/'+key+'?code='+device.code,expires_at:device.expires});
	}

	expiry(key, code) {
		const d = this.devices.get(key);
		return code && this.online(key) && code === d.code && d.expires > Date.now() ? d.expires : null;
	}

	// A printed URL is public. Only an explicit authenticated POST mints
	// a capability. The lifetime is scoped to this exact controller connection.
	challenge(key, memberId, session, operation) {
		const r = resourceDb.getByResourceId(key);
		const user = userDb.getById(memberId);
		if (!session || !user || !r?.static_access || !r.qr_access ||
			operation !== (r.type === 'door' ? 'unlock' : 'start')) return reject('Static access unavailable.');
		const decision = phoneDecision(r,user);
		if (!decision.granted) {
			audit(r,user,false,decision.message);
			return reject(decision.message);
		}
		const d = this.devices.get(key);
		if (!this.online(key) || d.id !== r.id) return reject(offline);
		if (d.pending) return reject('The controller is processing another request.');
		const now = Date.now();
		for (const [id, item] of d.challenges) if (item.expires <= now) d.challenges.delete(id);
		const nonce = randomUUID();
		const expires = now + 45000;
		d.challenges.set(memberId, { nonce, session:digest(session), operation, expires });
		return { nonce, expires_at:expires };
	}

	// Claim a live code synchronously, before waiting for any network I/O.
	async execute(key, memberId, { operation, code, sessionId, nonce, session }) {
		const r = resourceDb.getByResourceId(key);
		const user = userDb.getById(memberId);
		if (!user || user.archived_at || !r?.qr_access) return reject('Access unavailable.');
		if (!this.online(key)) return reject(offline);
		const device = this.devices.get(key);
		if (device.id !== r.id) return reject(offline);
		if (device.pending) return reject('The controller is processing another request.');
		let challenge;
		if (operation === 'stop') {
			const active = activeSession(r);
			if (!active || !['qr','static_qr'].includes(active.access_method) || active.id !== sessionId || active.user_id !== memberId)
				return reject('No matching active session.');
		} else {
			if (operation !== (r.type === 'door' ? 'unlock' : 'start')) return reject('Invalid operation.');
			if (r.static_access) {
				challenge = device.challenges.get(memberId);
				if (!session || !challenge || challenge.nonce !== nonce || challenge.operation !== operation ||
					challenge.session !== digest(session) || challenge.expires <= Date.now())
					return reject('Request expired or already used. Tap again to request access.');
				device.challenges.delete(memberId);
			} else if (nonce !== undefined || !this.expiry(key,code)) return reject(expired);
			const result = phoneDecision(r,user);
			if (!result.granted) {
				audit(r,user,false,result.message);
				return reject(result.message);
			}
		}
		clearTimeout(device.rotate);
		device.code = null;
		return new Promise(resolve => {
			// The static nonce is also the relay's idempotency key. Never retry an
			// unconfirmed pulse, and never extend a challenge at dispatch.
			const command_id = challenge?.nonce ?? randomUUID();
			const deadline = Math.min(Date.now()+5000, challenge?.expires ?? Infinity);
			const timeout = setTimeout(() => this.disconnect(key),Math.max(0,deadline-Date.now()));
			device.pending = { resolve, timeout, deadline, command_id, operation, sessionId, user, resource:r };
			try {
				send(device.ws,{type:'qr_command',command_id,operation,expires_at:deadline,
					...(operation === 'stop' ? {session_id:sessionId} : {})});
			} catch { this.disconnect(key); }
		});
	}

	receive(ws, message) {
		const device = this.devices.get(ws.qrKey);
		if (device?.ws !== ws) return;
		device.lastSeen = Date.now();
		const p = device.pending;
		if (message.type === 'qr_result' && p && message.command_id === p.command_id) {
			if (Date.now() >= p.deadline) return this.disconnect(device.key);
			this.finish(device,message.ok === true,'Controller rejected the request. Check the local controller.');
		} else if (message.type === 'session_end' && Number.isSafeInteger(message.session_id)) {
			// Local stop or reconnect with an interlock already off.
			if (p?.operation === 'stop' && p.sessionId === message.session_id) this.finish(device,true);
			else if (!p && logDb.endSession(message.session_id,device.id)) this.refresh(device.key);
		} else if (message.type === 'ping') send(ws,{type:'pong'});
	}

	finish(device, ok, failure) {
		const p = device.pending;
		clearTimeout(p.timeout);
		device.pending = null;
		const { resource:r, user, operation } = p;
		try {
			const result = getDb().transaction(() => {
				if (!ok) {
					if (operation !== 'stop') audit(r,user,false,failure);
					return reject(failure);
				}
				if (operation === 'stop') {
					if (!logDb.endSession(p.sessionId,r.id,user.id)) return reject('Session already ended.');
					return { message:'Session ended.' };
				}
				if (operation === 'start') {
					const decision = phoneDecision(resourceDb.getById(r.id),userDb.getById(user.id));
					if (!decision.granted) {
						audit(r,user,false,decision.message);
						return reject(decision.message);
					}
					logDb.startSession(user.id,r.id,method(r));
					return { message:'Session started.' };
				}
				audit(r,user,true,'Door unlock confirmed');
				return { message:'Door unlock confirmed.' };
			}).immediate();
			p.resolve(result);
			if (ok && result.error) this.disconnect(device.key);
			else this.refresh(device.key);
		} catch {
			p.resolve(reject(unconfirmed));
			this.disconnect(device.key);
		}
	}
}

// adapter-node bundles the HTTP routes separately from the native WS entry point.
export const qrAccess = globalThis[Symbol.for('makerpass.qrAccess')] ??= new QrAccess();
