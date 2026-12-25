import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

process.env.DB_PATH = ':memory:';
process.env.ORIGIN = 'http://127.0.0.1:3000';
process.env.SMTP_URL = 'smtp://127.0.0.1:1';
process.env.MAIL_FROM = 'club@example.org';

const { getDb, userDb, resourceDb, logDb, maintenanceDb } = await import('../src/lib/database.js');
const { saveMember } = await import('../src/lib/server/members.js');
const { phoneDecision } = await import('../src/lib/access.js');
const { submitJob } = await import('../src/lib/server/jobs.js');
const { completeWaiver, publish, waiverHistory, voidWaiver, attachment } = await import('../src/lib/server/waivers.js');
const { saveWelcome, queueWelcome, welcomeStatus, processWelcomes, preview } = await import('../src/lib/server/welcome.js');
const { requestCode, verifyCode, signOut } = await import('../src/lib/server/portal.js');
const { completions, study } = await import('../src/lib/server/lms.js');
const { applySubscription } = await import('../src/lib/server/stripe.js');
const db = getDb();
const decision = r => phoneDecision(resourceDb.getById(r.lastInsertRowid),userDb.getById(id));
const person = { name: 'Alex', email: 'alex@example.org' };
const form = data => new URLSearchParams(data);
let id, manual, reader;
beforeEach(() => {
	db.exec(`DELETE FROM portal_sessions; DELETE FROM waiver_records; DELETE FROM waivers; DELETE FROM machine_jobs;
		DELETE FROM member_activity; DELETE FROM welcomes; DELETE FROM training_completions;
		DELETE FROM resources; DELETE FROM users; UPDATE welcome_template SET automatic=0;`);
	reader = resourceDb.create({ name: 'Mill', type: 'machine' });
	manual = resourceDb.create({ name: 'Bandsaw', type: 'machine', manual_usage: true });
	id = saveMember(form({ ...person, resource_permissions: reader.lastInsertRowid })).id;
});

test('manual usage is scoped, deduplicated, service-aware and independent of access logs', () => {
	const resource = manual.lastInsertRowid;
	maintenanceDb.createInterval({resource_id:resource,interval_type:'usage',interval_value:50,warning_threshold:10,name:'Blade'});
	const job = form({ minutes: 43, request_id: randomUUID() });
	const submit = () => submitJob(manual.resourceId,id,job);
	assert.equal(submitJob(reader.resourceId,id,job),false);
	assert.equal(submitJob(manual.resourceId,null,job),false);
	for (const minutes of [0, -20, 1.5, Number.MAX_SAFE_INTEGER+1]) {
		assert.equal(submitJob(manual.resourceId,id,form({minutes,request_id:randomUUID()})),false);
	}
	assert.equal(submit(),true);
	assert.equal(submit(),false);
	assert.equal(logDb.counts().total,0);
	assert.equal(logDb.getTotalUsage(resource).total_minutes,43);
	assert.equal(maintenanceDb.getMaintenanceStatus(resource)[0].remainingMinutes,7);
	assert.equal(decision(manual).reason,'manual_tracking');
	assert.equal(logDb.getActiveSession(resource),undefined);
	db.exec("UPDATE machine_jobs SET submitted_at='2025-01-01T10:00:00.000Z'");
	assert.equal(logDb.getTotalUsage(resource,'2025-01-01T11:00:00.000Z').total_minutes,0);
	db.exec('UPDATE machine_jobs SET voided_at=CURRENT_TIMESTAMP');
	assert.equal(logDb.getTotalUsage(resource).total_minutes,0);
	resourceDb.updateStatus(resource,false);
	assert.equal(submitJob(manual.resourceId,id,form({minutes:2,request_id:randomUUID()})),false);
});

test('job times accept slicer hours and minutes or total minutes without starting a session', () => {
	const resource = manual.lastInsertRowid;
	maintenanceDb.createInterval({ resource_id:resource, interval_type:'usage', interval_value:600,
		display_unit:'hours', warning_threshold:10, name:'Service' });
	const log = fields => submitJob(manual.resourceId,id,form({ request_id:randomUUID(), ...fields }));
	for (const fields of [
		{}, {hours:'',minutes:''}, {hours:0,minutes:0}, {hours:1,minutes:60},
		{days:-1}, {days:1.5}, {days:'9'.repeat(400)}, {hours:-1,minutes:75}, {hours:1.5}, {minutes:'1e2'}, {hours:'foo'}
	]) assert.equal(log(fields),false);
	assert.equal(log({hours:'02',minutes:'05'}),true);
	assert.equal(log({hours:1,minutes:''}),true);
	assert.equal(log({hours:'',minutes:90}),true);
	assert.equal(log({minutes:15}),true);
	assert.equal(logDb.getTotalUsage(resource).total_minutes,290);
	assert.equal(maintenanceDb.getMaintenanceStatus(resource)[0].remainingMinutes,310);
	assert.equal(log({hours:24}),true);
	assert.equal(logDb.getTotalUsage(resource).total_minutes,1730);
	assert.equal(logDb.getActiveSession(resource),undefined);
	assert.equal(logDb.counts().total,0);
});

test('multi-day prints count once toward maintenance in all supported input formats', () => {
	const resource = manual.lastInsertRowid;
	maintenanceDb.createInterval({resource_id:resource,interval_type:'usage',interval_value:12000,
		display_unit:'hours',warning_threshold:30,name:'Nozzle'});
	for (const fields of [{days:2,hours:3,minutes:15},{hours:51,minutes:15},{minutes:3075}]) {
		const job = form({ ...fields, request_id:randomUUID() });
		assert.equal(submitJob(manual.resourceId,id,job),true);
		assert.equal(submitJob(manual.resourceId,id,job),false);
	}
	assert.equal(logDb.getTotalUsage(resource).total_minutes,9225);
	assert.equal(maintenanceDb.getMaintenanceStatus(resource)[0].remainingMinutes,2775);
	assert.equal(logDb.getActiveSession(resource),undefined);
	assert.equal(logDb.counts().total,0);
});

test('required waivers gate QR access without trapping a running session', () => {
	const scan = () => decision(reader);
	const prior = publish(form({title:'Shop rules',body:'First version'}));
	assert.ok(scan().granted);
	const session = logDb.startSession(id,reader.lastInsertRowid).lastInsertRowid;
	const waiver = publish(form({title:'Shop rules',body:'Second version',previous:prior,required:'on'}));
	assert.ok(logDb.endSession(session,reader.lastInsertRowid,id));
	assert.equal(scan().reason,'waiver_required');
	const signature = {waiver,signer:person.name,agree:'yes'};
	assert.throws(() => completeWaiver(id,form({...signature,waiver:prior})));
	assert.throws(() => completeWaiver(id,form({...signature,agree:''})));
	const record = completeWaiver(id,form(signature));
	assert.throws(() => completeWaiver(id,form(signature)));
	assert.equal(scan().granted,true);
	assert.throws(() => voidWaiver(id+1,record));
	voidWaiver(id,record);
	assert.equal(scan().reason,'waiver_required');
	assert.equal(waiverHistory(id).records[0].body,'Second version');
	assert.equal(waiverHistory(id).pending.length,1);
});

test('staff can verify an outside record without exposing its reference or attachment in the portal', async () => {
	const waiver = publish(form({title:'Shop',body:'External version',required:'on'}));
	const signature = {waiver,signer:person.name,agree:'yes', date:'2024-01-01'};
	assert.throws(() => completeWaiver(id,form(signature),true));
	await assert.rejects(attachment(new File(['not an image'],'scan.png')), /PDF/);
	await assert.rejects(attachment({size:6*1024*1024}), /5 MB/);
	const pdf = await attachment(new File(['%PDF-1.4\n%%EOF'],'scan.pdf'));
	const record = completeWaiver(id,form(signature),true,pdf);
	assert.equal(waiverHistory(id,true).records[0].file_type,'pdf');
	assert.equal('content' in waiverHistory(id,true).records[0],false);
	voidWaiver(id,record);
	completeWaiver(id,form({...signature,reference:'Archive 99'}),true);
	assert.equal(waiverHistory(id,true).records[0].reference,'Archive 99');
	assert.equal('reference' in waiverHistory(id).records[0],false);
	assert.equal(decision(reader).granted,true);
});

test('welcome template renders for manual Gmail, automation is opt-in and deduplicated', async () => {
	assert.equal(welcomeStatus(id),undefined);
	const vars = {subject:'Hello {{name}}',body:'Go to {{account}} or {{events}}',automatic:'on'};
	saveWelcome(form(vars));
	const message = preview(userDb.getById(id), process.env.ORIGIN);
	assert.equal(message.subject,'Hello Alex');
	assert.ok(message.body.endsWith('/community'));
	assert.throws(() => queueWelcome(id,process.env.ORIGIN,'send','stale'));
	queueWelcome(id,process.env.ORIGIN,'manual',message.key);
	assert.throws(() => queueWelcome(id,process.env.ORIGIN,'send',message.key));
	const other = saveMember(form({name:'Kim',email:'kim@example.org'})).id;
	queueWelcome(other,process.env.ORIGIN);
	const changed = saveMember(form({name:'Lee',email:'lee@example.org'})).id;
	db.prepare('UPDATE users SET archived_at=CURRENT_TIMESTAMP WHERE id=?').run(changed);
	const outbox = [];
	await processWelcomes(async (email,subject) => outbox.push({ email,subject }));
	await processWelcomes(async () => outbox.push('duplicate'));
	assert.deepEqual(outbox,[{email:'kim@example.org',subject:'Hello Kim'}]);
	assert.equal(welcomeStatus(id).status,'manual');
	assert.equal(welcomeStatus(changed).status,'skipped');
	assert.equal(db.prepare('SELECT COUNT(*) n FROM subscriptions').get().n,0);
});

test('Stripe imports are quiet and repeated subscription events do not queue duplicate welcomes', () => {
	saveWelcome(form({subject:'Welcome',body:'Hello',automatic:'on'}));
	const sub = { id:'sub_A', status:'active' };
	applySubscription({id:'cus_old',email:'old@example.org'},sub,'Plan');
	assert.equal(db.prepare('SELECT COUNT(*) n FROM welcomes').get().n,0);
	for (let i=0;i<2;i++) applySubscription({id:'cus_new',email:'new@example.org'},sub,'Plan',null,true);
	assert.equal(db.prepare('SELECT COUNT(*) n FROM welcomes').get().n,1);
});

test('learning uses the signed-in member session and preserves completions across sign-out', async () => {
	let otp;
	await requestCode(person.email,'test',async (_,subject,text) => { otp=text.match(/\d{8}/)[0]; });
	const portal = verifyCode(person.email,otp);
	const cookies = { get:()=>portal, delete:()=>{} };
	const learner = portalSession(cookies).member;
	study(learner.id,'getting-started-v1',form({ operation:'start',revision:0 }));
	study(learner.id,'getting-started-v1',form({ operation:'lesson',index:0,revision:1,member_id:id+1 }));
	assert.equal(completions(id).length,1);
	assert.equal(completions(id+1).length,0);
	signOut(cookies);
	assert.equal(portalSession(cookies),null);
	assert.equal(completions(id)[0].validity,'Valid');
});

const { updateTraining, configureTraining, memberTraining } = await import('../src/lib/server/training.js');
const requireCourse = (machine, course) => configureTraining(machine.resourceId,
	form({operation:'add', course, title:'Training'}));
function approve(row, operation='approve') {
	return updateTraining({memberId:id},form({machine:row.machine_key,requirement:row.requirement_id,
		signoff:row.signoff_id,operation,note:'Instructor verified'}));
}

test('training blocks only the assigned machine and manual verification is local, logged and reversible', () => {
	const other = resourceDb.create({type:'machine', name:'Second mill'});
	db.prepare('INSERT INTO user_resources(user_id,resource_id) VALUES(?,?)').run(id,other.lastInsertRowid);
	assert.throws(() => requireCourse(resourceDb.create({name:'Door',type:'door'}),'mill-v1'));
	requireCourse(reader,'mill-v1');
	assert.throws(() => requireCourse(reader,'mill-v1'));
	assert.equal(decision(other).granted,true);
	requireCourse(other,'mill-v1');
	const scan = () => decision(reader);
	assert.equal(scan().reason,'training_required');
	assert.equal(logDb.getActiveSession(reader.lastInsertRowid),undefined);
	const row = memberTraining(id,true).find(item => item.machine_key === reader.resourceId);
	assert.throws(() => updateTraining({machineKey:other.resourceId}, form({operation:'approve',member:id,requirement:row.requirement_id})));
	approve(row);
	assert.equal(decision(other).reason,'training_required');
	assert.equal(completions(id).length,0);
	assert.ok(scan().granted);
	const session = logDb.startSession(id,reader.lastInsertRowid).lastInsertRowid;
	const current = memberTraining(id,true).find(item => item.machine_key === reader.resourceId);
	approve(current,'revoke');
	assert.ok(logDb.endSession(session,reader.lastInsertRowid,id));
	assert.equal(scan().reason,'training_required');
	assert.equal(db.prepare("SELECT COUNT(*) n FROM member_activity WHERE user_id=? AND details LIKE '%mill-v1%'").get(id).n,2);
});

test('access requires all course IDs and preview and LMS completion cannot bypass other access rules', () => {
	requireCourse(reader,'mill-v1');
	requireCourse(reader,'shop-v2');
	const scope = {machineKey:reader.resourceId};
	const preview = () => updateTraining(scope,form({operation:'preview',member:id})).preview;
	assert.equal(preview().granted,false);
	assert.equal(logDb.counts().total,0);
	const complete = db.prepare('INSERT INTO training_completions(member_id,course,title) VALUES(?,?,?)');
	complete.run(id,'shop-v1','Training');
	complete.run(id,'mill-v1','Different display title');
	assert.equal(preview().granted,false);
	complete.run(id,'shop-v2','Training');
	assert.equal(preview().granted,true);
	assert.equal(logDb.counts().total,0);
	assert.equal(logDb.getActiveSession(reader.lastInsertRowid),undefined);
	const scan = () => decision(reader);
	assert.equal(scan().granted,true);
	db.exec('UPDATE users SET enabled=0');
	assert.equal(scan().reason,'user_disabled');
	db.exec("UPDATE users SET enabled=1,subscription_status='past_due'");
	assert.equal(scan().reason,'subscription_inactive');
	db.exec("UPDATE users SET subscription_status='active'");
	publish(form({title:'Shop',body:'Text',required:'on'}));
	assert.equal(scan().reason,'waiver_required');
	db.exec('DELETE FROM user_resources');
	assert.equal(scan().reason,'access_not_permitted');
});

test('removing a requirement discards old approvals but keeps independent LMS records', () => {
	requireCourse(reader,'mill-v1');
	const [row] = memberTraining(id,true);
	approve(row);
	configureTraining(reader.resourceId, form({operation:'remove',requirement:row.requirement_id}));
	requireCourse(reader,'mill-v1');
	assert.throws(() => approve(row));
	assert.equal(decision(reader).reason,'training_required');
	const [next] = memberTraining(id,true);
	approve(next);
	db.prepare("INSERT INTO training_completions(member_id,course,title) VALUES(?,'mill-v1','Mill')").run(id);
	approve(memberTraining(id,true)[0],'revoke');
	assert.equal(decision(reader).granted,true);
});

test('QR jobs enforce training even for members without machine permissions or with a stale open form', () => {
	const makeJob = () => submitJob(manual.resourceId,id,form({minutes:32,request_id:randomUUID()}));
	assert.equal(makeJob(),true);
	requireCourse(manual,'shop-v1');
	requireCourse(manual,'machine-v1');
	assert.equal(makeJob(),false);
	assert.equal(memberTraining(id).length,2);
	const [entry, second] = memberTraining(id,true);
	approve(entry);
	assert.equal(makeJob(),false);
	db.prepare('INSERT INTO training_completions(member_id,course,title) VALUES(?,?,?)').run(id,second.course,'Test');
	assert.equal(makeJob(),true);
	assert.equal(logDb.getTotalUsage(manual.lastInsertRowid).total_minutes,64);
	assert.equal(logDb.counts().total,0);
	approve(memberTraining(id,true).find(r=>r.signoff_id),'revoke');
	assert.equal(makeJob(),false);
});

const { activate, setupLink, pendingInvite, passwordLogin, changePassword, hasPassword } = await import('../src/lib/server/accounts.js');
const { portalSession } = await import('../src/lib/server/portal.js');
const pw = 'a test password for this isolated database';
const invite = member => setupLink(member,process.env.ORIGIN).split('/').at(-1);

test('first active Stripe subscription sends one setup link and password sign-in preserves member identity', async () => {
	const customer = {id:'cus_first',email:'stripe@example.org',name:'Sid'};
	const sub = {id:'sub_first', status:'incomplete'};
	const apply = () => applySubscription(customer,sub,'Workshop',null,true);
	apply();
	const sid = db.prepare('SELECT id FROM users WHERE customer_id=?').get(customer.id).id;
	assert.equal(welcomeStatus(sid),undefined);
	sub.status = 'active';
	apply();
	apply();
	const sent = [];
	await processWelcomes(async (email,subject,body) => sent.push({email,body}));
	apply();
	await processWelcomes(async () => sent.push('duplicate'));
	assert.equal(sent.length,1);
	assert.equal(sent[0].email,customer.email);
	const token = sent[0].body.match(/setup\/([0-9a-f]{64})/)[1];
	assert.equal(db.prepare('SELECT body FROM welcomes WHERE member_id=?').get(sid).body.includes(token),false);
	assert.equal(pendingInvite(token).id,sid);
	const sessions = await Promise.all([activate(token,pw),activate(token,pw)]);
	assert.equal(sessions.filter(Boolean).length,1);
	assert.equal(pendingInvite(token),undefined);
	assert.equal(setupLink(sid,process.env.ORIGIN),null);
	assert.equal(await passwordLogin(customer.email,'wrong','local'),null);
	const login = await passwordLogin(customer.email,pw,'local');
	assert.equal(portalSession({get:()=>login}).member.customer_id,customer.id);
	const next = await changePassword(login,pw+' again');
	assert.equal(portalSession({get:()=>login}),null);
	assert.equal(await passwordLogin(customer.email,pw,'local'),null);
	assert.equal(portalSession({get:()=>next}).member.id,sid);
});

test('setup expires on replacement, timeout, archive or a change of address', async () => {
	const old = invite(id);
	const expired = invite(id);
	assert.equal(await activate(old,pw),null);
	db.exec('UPDATE account_invites SET expires=0');
	assert.equal(await activate(expired,pw),null);
	const archived = invite(id);
	db.prepare('UPDATE users SET archived_at=CURRENT_TIMESTAMP WHERE id=?').run(id);
	db.prepare('UPDATE users SET archived_at=NULL WHERE id=?').run(id);
	assert.equal(await activate(archived,pw),null);
	const active = invite(id);
	assert.ok(await activate(active,pw));
	assert.ok(hasPassword(id));
	db.prepare("UPDATE users SET email='new@example.org' WHERE id=?").run(id);
	assert.equal(hasPassword(id),false);
	assert.equal(await passwordLogin('new@example.org',pw,'local'),null);
});

test('upgrading the 24-hour job table preserves reports, voids, indexes and request keys', async () => {
	const { initializeOperations } = await import('../src/lib/operations-schema.js');
	db.exec(`
		DROP TABLE machine_jobs;
		CREATE TABLE machine_jobs (
			id INTEGER PRIMARY KEY, resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
			member_id INTEGER NOT NULL REFERENCES users(id), minutes INTEGER NOT NULL CHECK(minutes BETWEEN 1 AND 1440),
			note TEXT NOT NULL, submitted_at TEXT NOT NULL, request_id TEXT UNIQUE NOT NULL, voided_at TEXT
		);
		CREATE INDEX machine_jobs_resource ON machine_jobs(resource_id,submitted_at);
	`);
	const insert = db.prepare("INSERT INTO machine_jobs VALUES(?,?,?,?,'PLA','2026-01-10',?,?)");
	const original = randomUUID();
	insert.run(15,manual.lastInsertRowid,id,1440,original,null);
	insert.run(18,manual.lastInsertRowid,id,25,randomUUID(),'2026-01-11');
	const rows = () => db.prepare('SELECT * FROM machine_jobs ORDER BY id').all();
	const before = rows();
	initializeOperations(db);
	initializeOperations(db);
	assert.deepEqual(rows(),before);
	assert.ok(db.pragma('index_list(machine_jobs)').some(i => i.name === 'machine_jobs_resource'));
	assert.equal(submitJob(manual.resourceId,id,form({minutes:1441,request_id:original})),false);
	assert.equal(submitJob(manual.resourceId,id,form({minutes:1441,request_id:randomUUID()})),true);
	assert.equal(logDb.getTotalUsage(manual.lastInsertRowid).total_minutes,2881);
	assert.deepEqual(db.pragma('foreign_key_check'),[]);
});
