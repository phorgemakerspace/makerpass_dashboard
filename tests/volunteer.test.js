import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_PATH = ':memory:';
const { getDb } = await import('../src/lib/database.js');
const { checkIn, changeStatus, reserveSeat, saveEvent, ticketByCode, voidTicket } = await import('../src/lib/server/events.js');
const { createScanner, revokeScanner, scannerLinks, volunteerCheckIn } = await import('../src/lib/server/volunteer.js');
const db = getDb();

function event(status = 'published') {
	const id = saveEvent(new URLSearchParams({
		title: 'Workshop', kind: 'Class', location: 'Shop', capacity: '20',
		start: '2099-05-04T15:00', end: '2099-05-04T18:00'
	}));
	if (status !== 'draft') changeStatus(id, status);
	return id;
}

const guest = { name: 'Attendee', email: 'attendee@example.org' };

test('volunteer access is event-specific, limited to check-in, and independently revocable', () => {
	const id = event(), other = event();
	const a = createScanner(id, 'Door A'), b = createScanner(id, 'Door B');
	const issued = reserveSeat(id, guest), wrong = reserveSeat(other, guest);
	assert.equal(scannerLinks(id).length, 2);
	assert.ok(!JSON.stringify(db.prepare('SELECT * FROM event_scanners').all()).includes(a.token));
	assert.ok(!JSON.stringify(scannerLinks(id)).includes('digest'));
	assert.equal(volunteerCheckIn('x'.repeat(64)), null);
	assert.equal(volunteerCheckIn(undefined), null);
	assert.throws(() => volunteerCheckIn(a.token, wrong.code), /does not match/);
	assert.throws(() => volunteerCheckIn(a.token, 'bad'), /code/);
	assert.equal(ticketByCode(wrong.code).checked_in_at, null);
	assert.throws(() => revokeScanner(other, a.id), /unavailable/);
	revokeScanner(id, a.id);
	assert.equal(volunteerCheckIn(a.token, issued.code), null);
	assert.equal(volunteerCheckIn(a.token), null);
	assert.equal(scannerLinks(id).length, 1);
	changeStatus(id, 'closed');
	assert.equal(volunteerCheckIn(b.token).attended, 0);
	const success = volunteerCheckIn(b.token, 'makerpass:' + issued.code);
	assert.equal(success.attended, 1);
	assert.equal(success.name, guest.name);
	assert.deepEqual(Object.keys(success).sort(), ['attended','booked','location','name','starts_at','timezone','title']);
	assert.equal(ticketByCode(issued.code).source, 'volunteer-' + b.id);
	assert.throws(() => volunteerCheckIn(b.token, issued.code), /Already/);
	assert.throws(() => checkIn(id, issued.code, 'staff'), /Already/);
	checkIn(id, issued.code, 'staff', true);
	assert.equal(volunteerCheckIn(b.token).attended, 0);
	voidTicket(id, issued.code);
	assert.throws(() => volunteerCheckIn(b.token, issued.code), /not valid/);
});

test('scanner links follow event cancellation, expire at the original end and respect an earlier end', () => {
	assert.throws(() => createScanner(event('draft'), 'Front'), /unavailable/);
	const id = event();
	assert.throws(() => createScanner(id, '  '), /label/);
	const original = createScanner(id, 'Front');
	db.prepare("UPDATE event_scanners SET expires_at='2000-01-01' WHERE id=?").run(original.id);
	assert.equal(volunteerCheckIn(original.token), null);
	assert.equal(scannerLinks(id).length, 0);
	const current = createScanner(id, 'Side');
	changeStatus(id, 'canceled');
	assert.equal(volunteerCheckIn(current.token), null);
	const moved = event();
	const active = createScanner(moved, 'Main');
	db.prepare("UPDATE events SET ends_at='2001-01-01' WHERE id=?").run(moved);
	assert.equal(volunteerCheckIn(active.token), null);
	assert.throws(() => createScanner(moved, 'Other'), /unavailable/);
});
