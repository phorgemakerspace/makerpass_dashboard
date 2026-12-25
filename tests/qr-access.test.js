import { test, beforeEach, afterEach } from 'node:test';
import { EventEmitter } from 'node:events';
import assert from 'node:assert/strict';

process.env.DB_PATH = ':memory:';
process.env.ORIGIN = 'https://shop.example.org';
const { getDb, resourceDb, userDb, permissionDb, logDb } = await import('../src/lib/database.js');
const { acceptsScan, qrAccess:hub, pairController } = await import('../src/lib/server/qr-access.js');
const { phoneDecision } = await import('../src/lib/access.js');
const { configureTraining, updateTraining, missingTraining } = await import('../src/lib/server/training.js');
const db = getDb();
let door, machine, owner, other;
const form = data => new URLSearchParams(data);
class Display extends EventEmitter {
	readyState = 1;
	messages = [];
	send(message) { this.messages.push(JSON.parse(message)); }
	terminate() { this.readyState=3; this.emit('close'); }
	ping() {}
	get last() { return this.messages.at(-1); }
	get code() { return new URL(this.last.url).searchParams.get('code'); }
	result(command_id,ok=true) { hub.receive(this,{type:'qr_result',command_id,ok}); }
}
function connect(resource, secret = pairController(resource.resource_id)) {
	const display = new Display();
	hub.connect(display,{resource_id:resource.resource_id,controller_key:secret});
	return display;
}
function create(name,type) {
	return resourceDb.getById(resourceDb.create({name,type,qr_access:true}).lastInsertRowid);
}
beforeEach(() => {
	db.exec('DELETE FROM access_logs; DELETE FROM resources; DELETE FROM training_completions; DELETE FROM users; DELETE FROM waivers');
	door=create('Entry','door');
	machine=create('Mill','machine');
	owner=userDb.create({name:'Casey',email:'casey@example.org'}).lastInsertRowid;
	other=userDb.create({name:'River',email:'river@example.org'}).lastInsertRowid;
	for (const user of [owner,other]) for (const r of [door,machine]) permissionDb.grant(user,r.id);
});
afterEach(() => {
	for (const id of hub.devices.keys()) hub.disconnect(id);
});

test('controller keys and challenges are scoped, rotated and invalidated on reconnect', async () => {
	const key=pairController(door.resource_id);
	const screen=connect(door,key);
	assert.equal(connect(machine,key).last.type,'auth_error');
	const d2=connect(machine);
	assert.ok(!screen.last.url.includes(key));
	assert.equal(hub.expiry(machine.resource_id,screen.code),null);
	assert.equal(hub.expiry(door.resource_id,d2.code),null);
	const old=screen.code;
	hub.refresh(door.resource_id);
	assert.notEqual(screen.code,old);
	assert.equal(hub.expiry(door.resource_id,old),null);
	const fresh=connect(door,key);
	assert.equal(hub.expiry(door.resource_id,screen.code),null);
	hub.devices.get(door.resource_id).expires=Date.now()-1;
	assert.ok((await hub.execute(door.resource_id,owner,{operation:'unlock',code:fresh.code})).error);
	assert.equal(logDb.counts().total,0);
	pairController(door.resource_id);
	assert.equal(hub.online(door.resource_id),false);
	assert.equal(connect(door,key).last.type,'auth_error');
});

test('a signed-in member can unlock exactly once, only after a matching acknowledgement', async () => {
	const display=connect(door);
	const request={operation:'unlock',code:display.code};
	const first=hub.execute(door.resource_id,owner,request);
	assert.ok((await hub.execute(door.resource_id,other,request)).error);
	assert.equal(display.last.operation,'unlock');
	assert.equal(logDb.counts().total,0);
	display.result('wrong command');
	assert.equal(logDb.counts().total,0);
	const command=display.last.command_id;
	display.result(command);
	display.result(command);
	assert.ok((await first).message);
	assert.ok((await hub.execute(door.resource_id,owner,request)).error);
	assert.equal(logDb.counts().granted,1);
	assert.equal(logDb.getAll()[0].access_method,'qr');
	assert.equal('rfid' in logDb.getAll()[0],false);
	assert.equal(logDb.getActiveSession(door.id),undefined);
});

test('inactive subscriptions, holds, permissions, waivers and machine training gate new sessions', async () => {
	const screen=connect(machine);
	const decision=()=>phoneDecision(resourceDb.getById(machine.id),userDb.getById(owner)).reason;
	db.prepare("UPDATE users SET subscription_status='past_due' WHERE id=?").run(owner);
	assert.equal(decision(),'subscription_inactive');
	db.prepare("UPDATE users SET subscription_status='active',enabled=0 WHERE id=?").run(owner);
	assert.equal(decision(),'user_disabled');
	db.exec('UPDATE users SET enabled=1');
	permissionDb.revoke(owner,machine.id);
	assert.equal(decision(),'access_not_permitted');
	permissionDb.grant(owner,machine.id);
	db.exec("INSERT INTO waivers(title,body,revision,required) VALUES('Test','Review',1,1)");
	assert.equal(decision(),'waiver_required');
	db.exec('DELETE FROM waivers');
	configureTraining(machine.resource_id,form({operation:'add',course:'getting-started-v1'}));
	assert.equal(decision(),'training_required');
	const request={operation:'start',code:screen.code};
	assert.ok((await hub.execute(machine.resource_id,owner,request)).error);
	assert.equal(screen.last.type,'qr_code');
	assert.equal(logDb.counts().denied,1);
	db.prepare("INSERT INTO training_completions(member_id,course,title) VALUES(?,'getting-started-v1','Intro')").run(owner);
	assert.equal(decision(),null);
	assert.equal(updateTraining({machineKey:machine.resource_id},form({member:owner,operation:'preview'})).preview.granted,true);
	resourceDb.updateStatus(machine.id,false);
	assert.ok((await hub.execute(machine.resource_id,owner,request)).error);
	assert.equal(screen.last.type,'qr_code');
});

test('only the session owner can stop from a phone, even after a hold, once per session', async () => {
	const screen=connect(machine);
	const key=machine.resource_id;
	const start=hub.execute(key,owner,{operation:'start',code:screen.code});
	assert.equal(logDb.getActiveSession(machine.id),undefined);
	screen.result(screen.last.command_id);
	assert.ok((await start).message);
	const id=screen.last.session_id;
	assert.equal(screen.last.type,'qr_active');
	assert.equal(pairController(key),null);
	const stop={operation:'stop',sessionId:id};
	assert.ok((await hub.execute(key,other,stop)).error);
	assert.ok((await hub.execute(key,owner,{...stop,sessionId:id+1})).error);
	assert.equal(screen.last.type,'qr_active');
	db.prepare("UPDATE access_logs SET session_start=datetime('now','-12 minutes') WHERE id=?").run(id);
	db.exec('UPDATE users SET enabled=0');
	const end=hub.execute(key,owner,stop);
	assert.equal(screen.last.session_id,id);
	screen.result(screen.last.command_id);
	assert.ok((await end).message);
	assert.ok((await hub.execute(key,owner,stop)).error);
	assert.equal(logDb.getTotalUsage(machine.id).total_minutes,12);
	assert.equal(logDb.counts().total,1);
	assert.deepEqual(logDb.getAll().map(r=>r.access_method),['qr','qr']);
	assert.equal(screen.last.type,'qr_code');
});

test('failure and late acknowledgement never grant access, offline stops remain open until confirmed', async () => {
	const key=machine.resource_id;
	const secret=pairController(key);
	const screen=connect(machine,secret);
	const start=()=>hub.execute(key,owner,{operation:'start',code:screen.code});
	const failed=start();
	screen.result(screen.last.command_id,false);
	assert.ok((await failed).error);
	const late=start();
	hub.devices.get(key).pending.deadline=Date.now()-1;
	screen.result(screen.last.command_id);
	assert.ok((await late).error);
	assert.equal(logDb.counts().granted,0);
	const next=connect(machine,secret);
	const good=hub.execute(key,owner,{operation:'start',code:next.code});
	next.result(next.last.command_id);
	await good;
	const sessionId=next.last.session_id;
	const end=hub.execute(key,owner,{operation:'stop',sessionId});
	next.terminate();
	assert.ok((await end).error);
	assert.equal(logDb.getActiveSession(machine.id).id,sessionId);
	// A lost controller can be replaced without fabricating a stop.
	const replacement=pairController(key);
	assert.equal(connect(machine,secret).last.type,'auth_error');
	const restored=connect(machine,replacement);
	assert.equal(restored.last.session_id,sessionId);
	hub.receive(next,{type:'session_end',session_id:sessionId});
	assert.equal(restored.last.type,'qr_active');
	hub.receive(restored,{type:'session_end',session_id:sessionId});
	assert.equal(restored.last.type,'qr_code');
	assert.equal(logDb.getActiveSession(machine.id),undefined);
});

test('only browser scans and same-origin login returns can carry live display codes', () => {
	const direct = { 'sec-fetch-site':'none', 'sec-fetch-dest':'document' };
	const login = { 'sec-fetch-site':'same-origin', 'sec-fetch-dest':'empty' };
	assert.equal(acceptsScan(new Headers(direct),false),true);
	assert.equal(acceptsScan(new Headers(login),true),true);
	assert.equal(acceptsScan(new Headers(login),false),false);
	for (const extra of [
		{ 'sec-fetch-site':'cross-site' }, { 'sec-fetch-site':'same-site' },
		{ 'sec-fetch-dest':'iframe' }, { purpose:'prefetch' }, { 'sec-purpose':'prefetch;prerender' }
	]) assert.equal(acceptsScan(new Headers({...direct,...extra}),false),false);
	assert.equal(acceptsScan(new Headers(),false),false);
});

test('scan prerequisites identify only missing courses and distinguish staff-only training', () => {
	for (const course of ['getting-started-v1','local-only']) {
		configureTraining(machine.resource_id,form({operation:'add',course,title:'In person'}));
	}
	const missing = () => missingTraining(owner,machine.id).map(m => [m.course,m.available]);
	assert.deepEqual(missing(),[['local-only',0],['getting-started-v1',1]]);
	db.prepare("INSERT INTO training_completions(member_id,course,title) VALUES(?,'getting-started-v1','Intro')").run(owner);
	assert.deepEqual(missing(),[['local-only',0]]);
	assert.equal(missingTraining(other,machine.id).length,2);
	assert.deepEqual(missingTraining(owner,door.id),[]);
});
