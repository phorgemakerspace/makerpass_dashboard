import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { pbkdf2Sync, randomUUID } from 'node:crypto';

process.env.DB_PATH = ':memory:';
const { getDb, userDb, permissionDb, resourceDb, logDb, adminDb, sessionDb, maintenanceDb } = await import('../src/lib/database.js');
const { saveMember } = await import('../src/lib/server/members.js');
const { scanCard } = await import('../src/lib/access.js');
const { applySubscription, syncMembers } = await import('../src/lib/server/stripe.js');
const { billingAction, billingView, money } = await import('../src/lib/server/billing.js');
const db = getDb();

function form(values) {
	const data = new FormData();
	for (const [key, value] of Object.entries(values)) data.set(key, value);
	return data;
}

const vera = { name: 'Vera', email: 'vera@example.org', rfid: 'ab1234de' };
const customer = { id: 'cus_A', email: vera.email, name: 'Stripe Name' };
const subscription = {
	id: 'sub_A', customer: 'cus_A', status: 'active', created: 10,
	cancel_at_period_end: false, current_period_end: 1800000000,
	items: { data: [{ price: { nickname: 'Monthly' } }] }
};
let machine, member;

beforeEach(() => {
	db.exec('DELETE FROM member_activity; DELETE FROM users; DELETE FROM resources; DELETE FROM admin;');
	const result = resourceDb.create({ type: 'machine', name: 'Mill' });
	machine = resourceDb.getById(result.lastInsertRowid);
	member = saveMember(form({ ...vera, resource_permissions: machine.id })).id;
});

test('initial setup is single use and sessions expire and revoke independently', async () => {
	await adminDb.createInitialAdmin('admin', 'testpass');
	assert.equal((await adminDb.createInitialAdmin('admin2', 'different')).changes, 0);
	const admin = await adminDb.verifyLogin('admin', 'testpass');
	const one = sessionDb.create(admin.id);
	const two = sessionDb.create(admin.id);
	assert.equal(sessionDb.isValid('admin-logged-in'), false);
	sessionDb.revoke(one);
	assert.equal(sessionDb.isValid(one), false);
	assert.equal(sessionDb.isValid(two), true);
	db.exec('UPDATE admin_sessions SET expires_at=0');
	assert.equal(sessionDb.isValid(two), false);
});

test('legacy login upgrades the password only on success', async () => {
	const old = pbkdf2Sync('old-password', 'makerpass-salt', 10000, 64, 'sha512').toString('hex');
	db.prepare("INSERT INTO admin(username, password_hash, api_key) VALUES('admin', ?, 'key')").run(old);
	assert.equal(await adminDb.verifyLogin('admin', 'wrong'), null);
	assert.equal(adminDb.getAdmin().password_hash, old);
	await adminDb.verifyLogin('admin', 'old-password');
	assert.match(adminDb.getAdmin().password_hash, /^scrypt\$/);
});

test('invalid permission rolls back the whole edit', () => {
	const result = saveMember(form({ ...vera, name: 'Changed', resource_permissions: 99999 }), member);
	assert.equal(result.status, 400);
	assert.equal(userDb.getById(member).name, vera.name);
	assert.ok(permissionDb.hasAccess(member, machine.id));
});

test('local members may have no card and placeholders cannot be scanned', () => {
	const result = saveMember(form({ ...vera, rfid: '', resource_permissions: machine.id }), member);
	assert.ok(result.success);
	assert.equal(scanCard(machine.resource_id, userDb.getById(member).rfid).reason, 'invalid_rfid');
	assert.equal(scanCard(machine.resource_id, vera.rfid).reason, 'invalid_rfid');
});

test('both protocols enforce holds, subscription state, resource settings and permissions', () => {
	for (const manageSession of [false, true]) {
		const scan = () => scanCard(machine.resource_id, vera.rfid, { manageSession });
		resourceDb.updateStatus(machine.id, false);
		assert.equal(scan().reason, 'resource_disabled');
		resourceDb.updateStatus(machine.id, true);
		db.exec("UPDATE users SET subscription_status='past_due'");
		assert.equal(scan().reason, 'subscription_inactive');
		db.exec("UPDATE users SET subscription_status='trialing', enabled=0");
		assert.equal(scan().reason, 'user_disabled');
		db.exec("UPDATE users SET enabled=1, archived_at=CURRENT_TIMESTAMP");
		assert.equal(scan().reason, 'user_disabled');
		db.exec('UPDATE users SET archived_at=NULL');
		permissionDb.revoke(member, machine.id);
		assert.equal(scan().reason, 'access_not_permitted');
		permissionDb.grant(member, machine.id);
		assert.equal(scan().type, manageSession ? 'session_started' : 'access_granted');
	}
});

test('sessions are scoped to one member and machine and end once', () => {
	const scan = card => scanCard(machine.resource_id, card, { manageSession: true });
	saveMember(form({ name: 'Lee', email: 'lee@example.org', rfid: '11223344', resource_permissions: machine.id }));
	const { session_id } = scan(vera.rfid);
	assert.equal(scan('11223344').reason, 'machine_in_use');
	assert.equal(logDb.endSession(session_id, machine.id + 1), false);
	assert.equal(logDb.getActiveSession(machine.id).user_id, member);
	assert.equal(scan(vera.rfid).type, 'session_ended');
	assert.equal(logDb.endSession(session_id, machine.id), false);
	assert.equal(logDb.getAll().length, 3);
});

test('maintenance ignores duplicate historical end events and clips time at service', () => {
	const row = { resource_id: machine.id, rfid: vera.rfid, success: true, usage_minutes: 60,
		session_end: '2026-01-01T11:00:00.000Z' };
	logDb.create({ ...row, session_start: '2026-01-01T10:00:00.000Z' });
	logDb.create(row);
	assert.equal(logDb.getTotalUsage(machine.id).total_minutes, 60);
	assert.equal(logDb.getTotalUsage(machine.id, '2026-01-01T10:35:00Z').total_minutes, 25);
	maintenanceDb.createInterval({ resource_id: machine.id, interval_type: 'usage', interval_value: 120 });
	assert.equal(maintenanceDb.getMaintenanceStatus(machine.id)[0].progress, 50);
});

test('sync never takes over an email match and respects local edits, holds and newer active plans', async () => {
	const stripe = { subscriptions: { list: () => [
		{ ...subscription, customer },
		{ ...subscription, id: 'sub_B', created: 20, status: 'canceled', customer }
	] } };
	assert.equal((await syncMembers(stripe)).conflicts, 1);
	assert.equal(userDb.getById(member).customer_id, null);
	applySubscription(customer, subscription, 'Monthly', member);
	db.exec("UPDATE users SET enabled=0, email='new@example.org', subscription_status='past_due'");
	assert.equal((await syncMembers(stripe)).updated, 1);
	assert.equal((await syncMembers(stripe)).unchanged, 1);
	const saved = userDb.getById(member);
	assert.equal(saved.name, vera.name);
	assert.equal(saved.email, 'new@example.org');
	assert.equal(saved.enabled, 0);
	assert.equal(saved.subscription_status, 'active');
	assert.equal(saved.subscription_id, 'sub_A');
});

function billingFixture() {
	const sub = { ...subscription };
	applySubscription(customer, sub, 'Monthly', member);
	const invoice = {
		id: 'in_A', number: '001', customer: customer.id, subscription: sub.id, created: 1700000000,
		status: 'paid', total: 5000, currency: 'usd',
		charge: { id: 'ch_A', customer: customer.id, invoice: 'in_A', currency: 'usd', paid: true,
			captured: true, amount_captured: 5000, amount_refunded: 1000 }
	};
	const calls = [];
	const stripe = {
		customers: { retrieve: () => customer },
		subscriptions: { list: () => [sub], retrieve: () => sub,
			update(id, change) { calls.push(change); return Object.assign(sub, change); } },
		invoices: { retrieve: () => invoice, list: () => ({ data: [invoice] }),
			pay(id) { calls.push(id); return { status: 'paid' }; } },
		refunds: { create(params, options) { calls.push({ params, options }); return { id: 're_A', status: 'succeeded' }; } }
	};
	const fields = { customer: customer.id, request_id: randomUUID(), target: invoice.id, confirm: 'yes',
		operation: 'refund', charge: invoice.charge.id, amount: 4000, currency: 'usd' };
	return { stripe, invoice, calls, fields };
}

test('refund is limited to the remaining charge, with a single-use request and local history', async () => {
	const { stripe, fields, calls } = billingFixture();
	const page = await billingView(stripe, userDb.getById(member));
	assert.equal(page.invoices[0].displayAmount, '40.00 USD');
	assert.equal(money(200, 'jpy'), '200 JPY');
	assert.equal((await billingAction(stripe, member, form(fields))).success, true);
	assert.equal((await billingAction(stripe, member, form(fields))).status, 409);
	assert.deepEqual(calls, [{ params: { charge: 'ch_A', amount: 4000 }, options: { idempotencyKey: 'makerpass-' + fields.request_id } }]);
	assert.match(db.prepare('SELECT details FROM member_activity WHERE request_id=?').get(fields.request_id).details, /succeeded/);
});

test('unconfirmed, changed or mismatched billing requests never reach Stripe writes', async () => {
	const { stripe, fields, invoice, calls } = billingFixture();
	for (const changes of [{ confirm: 'no' }, { amount: 3000 }, { charge: 'ch_B' }, { currency: 'eur' }]) {
		assert.equal((await billingAction(stripe, member, form({ ...fields, ...changes }))).status, 409);
	}
	invoice.charge.customer = 'cus_B';
	assert.equal((await billingAction(stripe, member, form(fields))).status, 409);
	invoice.customer = 'cus_B';
	invoice.status = 'open';
	invoice.amount_remaining = 4000;
	assert.equal((await billingAction(stripe, member, form({ ...fields, operation: 'pay', charge: '' }))).status, 409);
	assert.equal(calls.length, 0);
});

test('collect only the reviewed balance of an open subscription invoice', async () => {
	const { stripe, fields, invoice, calls } = billingFixture();
	Object.assign(invoice, { status: 'open', charge: null, amount_remaining: 4000 });
	assert.ok((await billingAction(stripe, member, form({ ...fields, operation: 'pay', charge: '' }))).success);
	assert.deepEqual(calls, ['in_A']);
});

test('period-end cancellation and undo retain access while the subscription is active', async () => {
	const { stripe, fields } = billingFixture();
	for (const operation of ['cancel', 'renew']) {
		const input = form({ ...fields, target: subscription.id, request_id: randomUUID(), operation,
			period: userDb.getById(member).subscription_expires });
		assert.ok((await billingAction(stripe, member, input)).success);
		assert.equal(userDb.getById(member).cancel_at_period_end, Number(operation === 'cancel'));
		assert.equal(scanCard(machine.resource_id, vera.rfid).type, 'access_granted');
	}
});

test('a timeout leaves a visible unconfirmed outcome and blocks resubmission', async () => {
	const { stripe, fields } = billingFixture();
	let attempts = 0;
	stripe.refunds.create = () => { attempts++; throw new Error('timeout'); };
	assert.equal((await billingAction(stripe, member, form(fields))).status, 502);
	assert.equal((await billingAction(stripe, member, form(fields))).status, 409);
	assert.equal(attempts, 1);
	assert.match(db.prepare('SELECT details FROM member_activity WHERE request_id=?').get(fields.request_id).details, /unconfirmed/);
});

test('an imported member stays archived through renewal and payment updates', () => {
	const newCustomer = { ...customer, email: 'new@example.org' };
	assert.equal(applySubscription(newCustomer, subscription, 'Monthly'), 'created');
	const imported = db.prepare('SELECT * FROM users WHERE customer_id=?').get(customer.id);
	assert.match(imported.rfid, /^TEMP/);
	db.prepare('UPDATE users SET archived_at = CURRENT_TIMESTAMP WHERE id = ?').run(imported.id);
	applySubscription(newCustomer, { ...subscription, status: 'past_due' }, 'Monthly');
	applySubscription(newCustomer, subscription, 'Monthly');
	assert.ok(userDb.getById(imported.id).archived_at);
	assert.equal(resourceDb.searchUsers('new@example.org').length, 0);
});

test('warning thresholds use remaining minutes for usage intervals', () => {
	maintenanceDb.createInterval({ resource_id: machine.id, interval_type: 'usage', interval_value: 100, warning_threshold: 40 });
	logDb.create({ resource_id: machine.id, rfid: vera.rfid, success: true,
		session_start: '2026-01-01T10:00:00Z', session_end: '2026-01-01T11:00:00Z' });
	assert.equal(maintenanceDb.getAllMaintenanceAlerts()[0].isWarning, true);
	assert.equal(maintenanceDb.getMaintenanceStatus(machine.id)[0].remainingMinutes, 40);
});
