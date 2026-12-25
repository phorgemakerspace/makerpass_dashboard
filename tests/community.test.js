import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { calendarRange } from '../src/lib/access-log.js';

process.env.DB_PATH = ':memory:';
delete process.env.SMTP_URL;
process.env.ORIGIN = 'https://makerpass.example.org';
const { getDb, logDb, resourceDb } = await import('../src/lib/database.js');
const { saveEvent, getEvent, publicEvent, changeStatus, reserveSeat, checkIn, voidTicket, ticketByCode, attendeeTickets, memberTicketList } =
	await import('../src/lib/server/events.js');
const { register, settleCheckout, refundTicket, recordRefund } = await import('../src/lib/server/checkout.js');
const { requestCode, verifyCode, portalSession } = await import('../src/lib/server/portal.js');
const { setConsent, notificationPage, notificationEmails } = await import('../src/lib/server/notifications.js');
const { directorReport } = await import('../src/lib/server/director.js');
const { authorized } = await import('../src/lib/server/service-auth.js');
const db = getDb();
const guest = { name: 'Test Guest', email: 'guest@example.org' };
function schedule(overrides = {}) {
	return new URLSearchParams({
		title: 'Intro to welding', kind: 'Class', location: 'Shop', capacity: '1',
		start: '2099-10-10T12:00', end: '2099-10-10T15:00', ...overrides
	});
}
function publish(fields) {
	const id = saveEvent(schedule(fields));
	changeStatus(id, 'published');
	return id;
}

test('all log views use the same decision, timestamp and local day beyond a page of results', () => {
	const resourceId = resourceDb.create({ type: 'door', name: 'Entrance' }).lastInsertRowid;
	const range = calendarRange('2026-03-08', '2026-03-08', 'America/New_York');
	assert.deepEqual(range, { from: '2026-03-08 05:00:00', until: '2026-03-09 04:00:00' });
	const add = db.prepare(`INSERT INTO access_logs(resource_id,reason,success,access_granted,timestamp,access_time,session_end)
		VALUES (?,'granted',?,0,?,'2001-01-01',?)`);
	for (let i = 0; i < 1001; i++) add.run(resourceId, 1, range.from, null);
	add.run(resourceId, 0, '2026-03-09 03:59:59', null);
	add.run(resourceId, 1, range.from, range.from);
	add.run(resourceId, 1, range.until, null);
	const today = DateTime.fromISO('2026-03-08T16:00:00Z');
	const counts = { granted: 1001, denied: 1, total: 1002 };
	assert.deepEqual(logDb.stats(undefined, today), counts);
	assert.deepEqual(logDb.counts({ resourceId, ...range }), counts);
	assert.equal(logDb.stats(resourceId, today).today, 1001);
	const rows = logDb.getAll({ resourceId, ...range, limit: 20 });
	assert.equal(rows[0].outcome, 'Denied');
	assert.equal(rows[1].outcome, 'Ended');
	assert.equal(rows[2].outcome, 'Granted');
	assert.equal(logDb.getAll({ resourceId, ...range, offset: 1000 }).length, 3);
});

test('drafts, capacity, reuse after void, and event-scoped check-in with an audit trail', () => {
	const id = saveEvent(schedule());
	assert.throws(() => reserveSeat(id, guest), /closed/);
	changeStatus(id, 'published');
	const ticket = reserveSeat(id, guest);
	assert.throws(() => reserveSeat(id, { ...guest, email: 'Guest@example.org' }), /already/);
	assert.throws(() => reserveSeat(id, { ...guest, email: 'other@example.org' }), /full/);
	voidTicket(id, ticket.code);
	assert.throws(() => checkIn(id, ticket.code, 'staff'), /not valid/);
	const replacement = reserveSeat(id, guest);
	assert.throws(() => checkIn(id + 1, replacement.code, 'staff'), /match/);
	checkIn(id, 'makerpass:' + replacement.code, 'scanner');
	assert.throws(() => checkIn(id, replacement.code, 'staff'), /Already/);
	assert.throws(() => voidTicket(id, replacement.code), /unused/);
	assert.equal(getEvent(id).attended, 1);
	checkIn(id, replacement.code, 'staff', true);
	assert.equal(getEvent(id).attended, 0);
	assert.equal(db.prepare('SELECT COUNT(*) n FROM attendance_history WHERE ticket_id=?').get(replacement.id).n, 2);
	changeStatus(id, 'canceled');
	assert.equal(ticketByCode(replacement.code).status, 'void');
});

test('paid registration reserves a seat, matches payment exactly, fulfills once and refunds', async () => {
	const id = publish({ price: '12.34' });
	let session;
	const stripe = { checkout: { sessions: { create: async params => {
		assert.equal(params.line_items[0].price_data.unit_amount, 1234);
		assert.equal(params.success_url, process.env.ORIGIN + '/community/tickets?checkout={CHECKOUT_SESSION_ID}');
		assert.equal(params.cancel_url, process.env.ORIGIN + '/community/tickets');
		session = { id: 'cs_test', mode: 'payment', status: 'complete', metadata: params.metadata,
			amount_total: 1234, payment_status: 'paid', currency: 'usd', payment_intent: 'pi_test' };
		return { id: session.id, url: 'https://checkout.example.org/' };
	} } }, refunds: { create: async params => {
		assert.equal(params.amount, 1234);
		assert.equal(params.payment_intent, 'pi_test');
		return { status: 'succeeded' };
	} } };
	await register(id, guest, stripe, process.env.ORIGIN);
	const { code } = db.prepare('SELECT code FROM tickets WHERE event_id=?').get(id);
	assert.throws(() => checkIn(id, code, 'scanner'), /not valid/);
	assert.throws(() => changeStatus(id, 'canceled'), /payments/);
	for (const bad of [{ amount_total: 2 }, { metadata: {} }, { currency: 'cad' }, { payment_status: 'unpaid' }]) {
		await settleCheckout({ ...session, ...bad });
		assert.equal(getEvent(id).reserved, 1);
	}
	await settleCheckout(session);
	await settleCheckout(session);
	assert.equal(getEvent(id).revenue, 1234);
	assert.equal(getEvent(id).booked, 1);
	assert.equal('revenue' in publicEvent(getEvent(id)), false);
	await refundTicket(stripe, id, code);
	recordRefund({ refunded: true, payment_intent: 'pi_test' });
	await settleCheckout(session);
	assert.equal(ticketByCode(code).status, 'refunded');
	assert.equal(getEvent(id).revenue, 0);
	assert.equal(publicEvent(getEvent(id)).available, 1);
});

test('expired or failed Checkout releases capacity without issuing a ticket', async () => {
	const id = publish({ price: '20' });
	const stripe = { checkout: { sessions: { create: async () => { throw Error(); } } } };
	await assert.rejects(register(id, guest, stripe, process.env.ORIGIN), /could not start/);
	let session;
	stripe.checkout.sessions.create = async params => {
		session = { id: 'cs_expired', metadata: params.metadata, mode: 'payment', status: 'expired' };
		return { ...session, url: 'https://checkout.example.org/' };
	};
	await register(id, guest, stripe, process.env.ORIGIN);
	await settleCheckout(session);
	assert.equal(publicEvent(getEvent(id)).available, 1);
	assert.equal(reserveSeat(id, guest, true).price, 0);
});

test('codes expire on use, throttle requests, cap guesses and revoke sessions on archive', async () => {
	const email = 'member@example.org';
	const id = db.prepare("INSERT INTO users(name, email) VALUES('Member',?)").run(email).lastInsertRowid;
	let code;
	const capture = async (_, subject, body) => { code = body.match(/\d{8}/)[0]; };
	await requestCode(email, 'test', capture);
	await requestCode(email, 'test', () => assert.fail('duplicate code'));
	const token = verifyCode(email, code);
	assert.ok(token);
	assert.equal(verifyCode(email, code), null);
	const cookies = { get: () => token };
	assert.equal(portalSession(cookies).member.id, id);
	const event = publish();
	reserveSeat(event, { name: 'Unverified', email });
	assert.equal(attendeeTickets(null, id).length, 0);
	db.prepare('UPDATE users SET archived_at=CURRENT_TIMESTAMP WHERE id=?').run(id);
	assert.equal(portalSession(cookies), null);
	db.prepare('UPDATE users SET archived_at=NULL WHERE id=?').run(id);
	assert.equal(portalSession(cookies), null);
	await requestCode(email, 'test', capture);
	for (let i = 0; i < 5; i++) assert.equal(verifyCode(email, '00000000'), null);
	assert.equal(verifyCode(email, code), null);
});

test('notification exports include only explicit opt-ins, deduplicate email and honor old unsubscribe links', () => {
	assert.deepEqual(notificationPage(),{emails:[],total:0,nextCursor:null});
	setConsent(guest.email,true,'verified account');
	const token = () => db.prepare('SELECT token FROM subscriptions WHERE email=?').get(guest.email).token;
	const firstToken = token();
	setConsent(guest.email.toUpperCase(),true,'verified account');
	setConsent('other@example.org',false,'staff recorded request');
	assert.throws(() => setConsent('a@example.org,b@example.org',true,'staff recorded request'));
	assert.deepEqual(notificationEmails(),[guest.email]);
	assert.equal(token(),firstToken);
	setConsent(guest.email,false,'unsubscribe link');
	assert.deepEqual(notificationEmails(),[]);
	setConsent(guest.email,true,'verified account');
	assert.notEqual(token(),firstToken);
	assert.equal(directorReport('members',7).notificationRecipients,1);
	assert.deepEqual(notificationPage(),{emails:[guest.email],total:1,nextCursor:null});
	assert.equal(db.prepare('SELECT count(*) n FROM consent_history WHERE email=?').get(guest.email).n,3);
});

test('multi-page notification exports abort if preferences change mid-list', () => {
	const initialCount = notificationEmails().length;
	for (let i=0;i<404;i++) setConsent('guest'+i+'@example.org',true,'verified account');
	const first = notificationPage();
	assert.equal(first.emails.length,200);
	assert.equal(first.total,initialCount+404);
	const second = notificationPage(first.nextCursor);
	const last = notificationPage(second.nextCursor);
	assert.equal(last.nextCursor,null);
	assert.deepEqual([...first.emails,...second.emails,...last.emails],notificationEmails());
	setConsent(first.emails[0],false,'unsubscribe link');
	assert.equal(notificationPage(first.nextCursor),null);
	assert.equal(notificationPage('bad.cursor'),null);
	assert.equal(notificationPage().total,initialCount+403);
	assert.ok(!notificationEmails().includes(first.emails[0]));
});

test('director and scanner credentials are separate and reports omit individual records', () => {
	const token = 'd'.repeat(48);
	const request = new Request(process.env.ORIGIN, { headers: { authorization: 'Bearer ' + token } });
	assert.equal(authorized(request, undefined), false);
	assert.equal(authorized(request, 's'.repeat(48)), false);
	assert.equal(authorized(request, token), true);
	for (const topic of ['members', 'events', 'operations']) {
		assert.doesNotMatch(JSON.stringify(directorReport(topic, 7)), /example\.org|ABC12345|Test Guest|payment_id|checkout_id/);
	}
});

test('refund delivery order and pending refunds cannot admit a guest', async () => {
	const { checkRefund } = await import('../src/lib/server/checkout.js');
	const id = publish({ price: '15' });
	const start = async key => {
		let checkout;
		const stripe = { checkout: { sessions: { create: async data => {
			checkout = { mode: 'payment', status: 'complete', payment_status: 'paid',
				amount_total: 1500, currency: 'usd', metadata: data.metadata, payment_intent: 'pi_' + key, id: 'cs_' + key };
			return { id: checkout.id, url: 'https://checkout.example.org/' };
		} } } };
		await register(id, guest, stripe, process.env.ORIGIN);
		return checkout;
	};
	const early = await start('early');
	recordRefund({ refunded: true, payment_intent: early.payment_intent, metadata: early.metadata });
	await settleCheckout(early);
	assert.equal(getEvent(id).booked, 0);
	const normal = await start('normal');
	await settleCheckout(normal);
	const { code } = db.prepare('SELECT code FROM tickets WHERE checkout_id=?').get(normal.id);
	let pending;
	const api = { refunds: {
		create: async ({metadata}) => pending = { metadata, status: 'pending' },
		list: () => [{ ...pending, status: 'failed' }]
	} };
	assert.equal(await refundTicket(api, id, code), 'pending');
	assert.throws(() => checkIn(id, code, 'staff'), /not valid/);
	await assert.rejects(refundTicket(api, id, code), /pending/);
	assert.equal(await checkRefund(api, id, code), 'failed');
	assert.equal(checkIn(id, code, 'staff'), guest.name);
});


test('My tickets shows the next visit first, keeps history and only exposes usable passes', () => {
	const ticket = { price: 0, code: 'pass', status: 'issued', email: 'hidden@example.org', payment_id: 'private',
		starts_at: '2099-06-01', ends_at: '2099-06-02' };
	const { upcoming, history } = memberTicketList([
		{ ...ticket, id: 1, status: 'void' },
		{ ...ticket, id: 2, status: 'reserved', checkout_id: 'secret' },
		{ ...ticket, id: 3, refunding: true, price: 750 },
		{ ...ticket, id: 4, status: 'refunded' },
		{ ...ticket, id: 5, starts_at: '2099-05-01', ends_at: '2099-05-02' },
		{ ...ticket, id: 6, starts_at: '2099-03-01', ends_at: '2099-03-02', checked_in_at: '2099-03-01' }
	], '2099-04-01');
	assert.deepEqual(upcoming.map(t => t.id), [5, 3, 2]);
	assert.equal(upcoming[0].code, 'pass');
	assert.equal(upcoming[0].cancelable, true);
	assert.equal(upcoming[1].status, 'Refund pending');
	assert.equal(upcoming[2].resume, true);
	assert.deepEqual(history.map(t => t.status), ['Refunded', 'Attended']);
	assert.ok([...upcoming.slice(1), ...history].every(t => !t.code && !t.cancelable));
	assert.doesNotMatch(JSON.stringify({ upcoming, history }), /hidden@example|private|secret/);
});

test('guest Stripe returns stay on the public event', async () => {
	const id = publish({ price: '15' });
	let options;
	const stripe = { checkout: { sessions: { create: async params => {
		options = params;
		return { id: 'cs_guest_return', url: 'https://checkout.example.org/' };
	} } } };
	await register(id, guest, stripe, process.env.ORIGIN, true);
	const back = process.env.ORIGIN + '/community/' + id;
	assert.equal(options.success_url, back + '?checkout={CHECKOUT_SESSION_ID}');
	assert.equal(options.cancel_url, back);
});
