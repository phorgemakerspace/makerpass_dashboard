// Run after npm run build. Exercises the real HTTP routes and WebSocket adapter
// together in one isolated, loopback-only instance. No hardware is involved.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import WebSocket from 'ws';

const dir = mkdtempSync(join(tmpdir(), 'makerpass-label-'));
const server = createServer().listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = process.env.ORIGIN = 'http://127.0.0.1:' + server.address().port;
process.env.DB_PATH = join(dir, 'test.db');
const { adminDb, getDb, permissionDb, resourceDb, userDb } = await import('../src/lib/database.js');
const { startSession } = await import('../src/lib/server/portal.js');
const { pairController, qrAccess } = await import('../src/lib/server/qr-access.js');
const { initControllers } = await import('../src/lib/websocket.js');
const { handler } = await import('../build/handler.js');
server.on('request',handler);
initControllers(server);
let ws, key;
try {
	await adminDb.createInitialAdmin('test', randomUUID());
	const email = 'member@example.org';
	const id = userDb.create({name:'Sample', email}).lastInsertRowid;
	const door = resourceDb.create({type:'door', name:'Side door', static_access:true});
	permissionDb.grant(id,door.lastInsertRowid);
	key = door.resourceId;
	const url = origin+'/use/'+key;
	const cookie = 'portal='+startSession(email,id);
	const commands = [];
	const secret = pairController(key);
	ws = new WebSocket(origin.replace('http:', 'ws:')+'/ws');
	await once(ws,'open');
	const ready = new Promise(resolve => ws.on('message',raw=>{
		const msg = JSON.parse(raw);
		assert.notEqual(msg.type,'qr_code');
		if (msg.type === 'qr_static') resolve();
		if (msg.type === 'qr_command') {
			commands.push(msg);
			ws.send(JSON.stringify({type:'qr_result',command_id:msg.command_id,ok:true}));
		}
	}));
	ws.send(JSON.stringify({type:'qr_auth',resource_id:key,controller_key:secret}));
	const timeout = setTimeout(()=>{ throw new Error('No controller response'); },5000);
	await ready;
	clearTimeout(timeout);

	const post = (body, login=cookie, site=origin) => fetch(url+'/challenge',{
		method:'POST', headers:{cookie:login,origin:site,'content-type':'application/json'},
		body:JSON.stringify({operation:'unlock',...body})
	});
	assert.equal((await fetch(url,{redirect:'manual'})).status,303);
	const html = await (await fetch(url,{headers:{cookie}})).text();
	assert.match(html,/Unlock/);
	assert.ok(!html.includes(secret));
	const issue = {phase:'issue'};
	assert.equal((await post(issue,'')).status,401);
	assert.equal((await post(issue,'portal='+startSession('guest@example.org',null))).status,401);
	assert.equal((await post(issue,cookie,'https://other.example.org')).status,403);
	const response = await post(issue);
	assert.equal(response.status,200);
	assert.match(response.headers.get('cache-control'),/no-store/);
	const { nonce } = await response.json();
	const redeem = {phase:'redeem',nonce};
	assert.equal((await post(redeem,'portal='+startSession(email,id))).status,409);
	assert.equal(commands.length,0);
	const results = await Promise.all([post(redeem),post(redeem)]);
	assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
	assert.equal((await post(redeem)).status,409);
	assert.deepEqual(commands.map(c=>c.command_id),[nonce]);
	console.log('Static QR passed authentication, origin, session binding, concurrent redemption and replay checks.');
} finally {
	if (key) qrAccess.disconnect(key);
	ws?.terminate();
	await new Promise(resolve => server.close(resolve));
	getDb().close();
	rmSync(dir,{recursive:true,force:true});
}
