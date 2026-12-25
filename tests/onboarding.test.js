import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_PATH = ':memory:';
process.env.ORIGIN = 'https://demo.example.org';
process.env.SMTP_URL = 'smtp://127.0.0.1:1';
process.env.MAIL_FROM = 'club@example.org';
const { getDb, resourceDb, permissionDb, userDb } = await import('../src/lib/database.js');
const { phoneDecision } = await import('../src/lib/access.js');
const { applySubscription } = await import('../src/lib/server/stripe.js');
const { approveMember, onboardingStatus, onboardingPolicy, savePolicy } = await import('../src/lib/server/onboarding.js');
const { processWelcomes } = await import('../src/lib/server/welcome.js');
const { publish, completeWaiver, voidWaiver } = await import('../src/lib/server/waivers.js');
const { activate } = await import('../src/lib/server/accounts.js');
const { study } = await import('../src/lib/server/lms.js');
const db = getDb();
const form = obj => new URLSearchParams(obj);
const customer = {id:'cus_new',email:'pat@example.org',name:'Pat'};
const course = 'getting-started-v1';
let door, other, machine;
const apply = (status='active',signup=true) => applySubscription(customer,{status,id:'sub_1'},'Monthly',null,signup);
const member = () => db.prepare('SELECT id FROM users WHERE customer_id=?').get(customer.id).id;
const check = (resource=door) => phoneDecision(resource,userDb.getById(member()));
const requireWaiver = () => publish(form({title:'Test',body:'Demo only',required:'on'}));
const sign = waiver => completeWaiver(member(),form({waiver,agree:'yes',signer:'Pat'}));
async function train() {
	study(member(),course,form({operation:'start',revision:0}));
	study(member(),course,form({operation:'lesson',revision:1,index:0}));
}
async function createPassword() {
	const outbox = [];
	await processWelcomes(async (to,subject,body) => outbox.push({to,body}));
	assert.equal(outbox.length,1);
	assert.equal(outbox[0].to,customer.email);
	const token = outbox[0].body.match(/setup\/([a-f0-9]{64})/)[1];
	assert.ok(await activate(token,'demo-test-password'));
}
beforeEach(() => {
	db.exec(`UPDATE onboarding_policy SET door_id=NULL,course=NULL,approval=0;
		DELETE FROM portal_sessions; DELETE FROM member_activity; DELETE FROM welcomes; DELETE FROM waiver_records;
		DELETE FROM training_completions; DELETE FROM waivers; DELETE FROM resources; DELETE FROM users;`);
	const resource = type => resourceDb.getById(resourceDb.create({name:type,type}).lastInsertRowid);
	door=resource('door'); other=resource('door'); machine=resource('machine');
});

test('Stripe signup automatically enables only the chosen entry after account setup, safety and every required waiver',async () => {
	assert.equal(onboardingPolicy().approval,0);
	savePolicy(form({door:door.id,course}));
	const first=requireWaiver(),second=requireWaiver();
	apply('incomplete');
	assert.equal(permissionDb.hasAccess(member(),door.id),false);
	apply(); apply();
	assert.equal(check().reason,'waiver_required');
	assert.equal(check(other).reason,'access_not_permitted');
	assert.equal(check(machine).reason,'access_not_permitted');
	sign(first);
	assert.equal(check().reason,'waiver_required');
	const record=sign(second);
	assert.equal(check().reason,'setup_required');
	await createPassword();
	assert.equal(check().reason,'training_required');
	await train();
	assert.equal(check().granted,true);
	voidWaiver(member(),record);
	assert.equal(check().reason,'waiver_required');
	sign(second);
	apply('past_due');
	assert.equal(check().reason,'subscription_inactive');
	apply();
	assert.equal(check().granted,true);
	db.exec("UPDATE training_completions SET expires_at=datetime('now','-1 day')");
	assert.equal(check().reason,'training_required');
	db.exec('UPDATE training_completions SET expires_at=NULL,revoked_at=CURRENT_TIMESTAMP');
	assert.equal(check().reason,'training_required');
});

test('approval is independent from local holds, billing and manually revoked permissions',async () => {
	savePolicy(form({door:door.id,course,approval:'on'}));
	apply('trialing');
	await createPassword(); await train();
	assert.equal(check().reason,'waiver_unavailable');
	sign(requireWaiver());
	assert.equal(check().reason,'approval_required');
	savePolicy(form({door:other.id,course}));
	apply();
	assert.equal(onboardingStatus(member()).approval_pending,1);
	assert.equal(check(other).granted,false);
	db.exec('UPDATE users SET enabled=0');
	approveMember(member());
	assert.throws(()=>approveMember(member()));
	assert.equal(check().reason,'user_disabled');
	db.exec('UPDATE users SET enabled=1');
	assert.equal(check().granted,true);
	permissionDb.revoke(member(),door.id);
	apply();
	assert.equal(check().reason,'access_not_permitted');
	assert.equal(db.prepare('SELECT COUNT(*) n FROM welcomes').get().n,1);
});

test('missing configuration and bulk imports never guess an entrance or enroll existing subscribers', () => {
	assert.throws(()=>savePolicy(form({door:machine.id,course})));
	assert.throws(()=>savePolicy(form({door:door.id,course:'unpublished'})));
	assert.throws(()=>savePolicy(form({door:door.id})));
	apply('active',false);
	savePolicy(form({door:door.id,course,approval:'on'}));
	apply();
	assert.equal(onboardingStatus(member()),undefined);
	assert.equal(check().reason,'access_not_permitted');
	assert.equal(db.prepare('SELECT COUNT(*) n FROM welcomes').get().n,0);
});
