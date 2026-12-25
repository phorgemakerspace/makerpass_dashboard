import { randomBytes } from 'node:crypto';
import { DateTime } from 'luxon';
import { adminDb, getDb } from '../database.js';
import { remaining } from '../event-format.js';
import { validateEmail } from '../auth.js';

export class EventProblem extends Error {}

function requireCondition(ok, message) {
	if (!ok) throw new EventProblem(message);
}

const schedule = `
	SELECT e.*, COUNT(t.id) FILTER (WHERE t.status = 'issued' OR t.checked_in_at IS NOT NULL) AS booked,
		COUNT(t.id) FILTER (WHERE t.status = 'reserved') AS reserved,
		COUNT(t.checked_in_at) AS attended,
		COALESCE(SUM(t.price) FILTER (WHERE t.status = 'issued'), 0) AS revenue
	FROM events e LEFT JOIN tickets t ON t.event_id = e.id`;

export function publicEvent(event) {
	if (!event) return null;
	const { id, kind, title, status, instructor, description, location, starts_at, ends_at, price } = event;
	return { id, kind, title, status, instructor, description, location, starts_at, ends_at, price,
		available: remaining(event) };
}

export function events(publicOnly = false) {
	return getDb().prepare(schedule + (publicOnly ? " WHERE e.status='published' AND e.ends_at > ?" : '') +
		' GROUP BY e.id ORDER BY e.starts_at, e.id').all(...(publicOnly ? [new Date().toISOString()] : []));
}

export function getEvent(id) {
	return getDb().prepare(schedule + ' WHERE e.id = ? GROUP BY e.id').get(id);
}

export function saveEvent(data, id = null, payments = false) {
	const field = name => String(data.get(name) || '').trim();
	const title = field('title'), kind = field('kind'), location = field('location');
	const description = field('description'), instructor = field('instructor');
	const capacity = Number(field('capacity')), cost = field('price') || '0';
	const zone = adminDb.getTimezone();
	const date = key => {
		const raw = field(key);
		const value = DateTime.fromISO(raw, { zone });
		requireCondition(value.isValid && value.toFormat("yyyy-MM-dd'T'HH:mm") === raw && value.getPossibleOffsets().length === 1,
			'Choose an unambiguous local date and time for the event.');
		return value.toUTC().toISO();
	};
	const start = date('start'), end = date('end');
	requireCondition(start < end, 'The end must be later than the start.');
	requireCondition(title && title.length <= 140 && location && location.length <= 200 && instructor.length <= 120 &&
		description.length <= 6000 && ['Event','Class','Workshop'].includes(kind), 'Check the event details.');
	requireCondition(Number.isInteger(capacity) && capacity >= 1 && capacity <= 100000, 'Enter a valid capacity.');
	requireCondition(/^\d{1,6}(\.\d{1,2})?$/.test(cost) && (!Number(cost) || Number(cost) >= 0.5), 'Use zero or at least $0.50.');
	const price = Math.round(Number(cost) * 100);
	const db = getDb();
	return db.transaction(() => {
		const fields = { title, kind, description, instructor, location, capacity, price, start, end };
		if (!id) return db.prepare(`INSERT INTO events(title,kind,description,instructor,location,capacity,price,starts_at,ends_at,status)
			VALUES (@title,@kind,@description,@instructor,@location,@capacity,@price,@start,@end,'draft')`).run(fields).lastInsertRowid;
		const event = getEvent(id);
		requireCondition(event && event.status !== 'canceled', 'Event unavailable.');
		requireCondition(event.status !== 'published' || !price || payments,
			'Configure Stripe and its webhook before offering paid tickets.');
		requireCondition(capacity >= event.booked + event.reserved, 'Capacity cannot be lower than the number of held and issued seats.');
		requireCondition(!event.reserved || price === event.price, 'Wait until open payments finish to change the price.');
		db.prepare(`UPDATE events SET title=@title, kind=@kind, description=@description, instructor=@instructor,
			location=@location, capacity=@capacity, price=@price, starts_at=@start, ends_at=@end WHERE id=@id`).run({ ...fields, id });
		return id;
	}).immediate();
}

export function changeStatus(id, status) {
	const db = getDb();
	db.transaction(() => {
		const event = getEvent(id);
		requireCondition(event && event.status !== 'canceled' && ['published','closed','canceled'].includes(status), 'Event unavailable.');
		if (status === 'canceled') {
			requireCondition(!event.reserved && !event.revenue && !event.attended, 'Resolve pending payments and refund paid tickets before canceling. Events with attendance cannot be canceled.');
			db.prepare("UPDATE tickets SET status='void' WHERE event_id=? AND status='issued'").run(id);
		}
		db.prepare('UPDATE events SET status=? WHERE id=?').run(status, id);
	}).immediate();
}

export function reserveSeat(eventId, { name, email, memberId = null }, staff = false) {
	const db = getDb();
	return db.transaction(() => {
		const event = getEvent(eventId);
		requireCondition(event && (event.status === 'published' || (staff && event.status === 'closed')) &&
			event.ends_at > new Date().toISOString(), 'Registration is closed.');
		if (memberId) {
			const member = db.prepare('SELECT * FROM users WHERE id=? AND archived_at IS NULL').get(memberId);
			requireCondition(member, 'Member unavailable.');
			({ name, email } = member);
		}
		email = String(email || '').trim().toLowerCase();
		name = String(name || '').trim();
		requireCondition(name && name.length <= 120 && validateEmail(email) && email.length <= 254 && !/[\r\n,;<>]/.test(email), 'Enter a name and a valid email.');
		requireCondition(!db.prepare("SELECT 1 FROM tickets WHERE event_id=? AND (email=? OR member_id=?) AND status IN ('issued','reserved')").get(eventId, email, memberId),
			'This email already has a registration for this event.');
		requireCondition(event.booked + event.reserved < event.capacity, 'This event is full.');
		const code = randomBytes(16).toString('hex');
		const price = staff ? 0 : event.price;
		db.prepare('INSERT INTO tickets(event_id,member_id,name,email,code,price,status) VALUES(?,?,?,?,?,?,?)')
			.run(eventId, memberId, name, email, code, price, price ? 'reserved' : 'issued');
		return ticketByCode(code);
	}).immediate();
}

export function ticketByCode(code) {
	return getDb().prepare('SELECT * FROM ticket_state WHERE code=?').get(code);
}

export function attendeeTickets(email, memberId) {
	return getDb().prepare(`SELECT t.*, e.title, e.kind, e.starts_at, e.ends_at, e.location
		FROM ticket_state t JOIN events e ON e.id=t.event_id
		WHERE t.member_id=? OR (t.member_id IS NULL AND t.email=?) ORDER BY e.starts_at DESC`).all(memberId, email);
}

export function voidTicket(eventId, code) {
	const result = getDb().prepare(`UPDATE tickets SET status='void' WHERE event_id=? AND code=? AND status='issued'
		AND checked_in_at IS NULL AND price=0`).run(eventId, code);
	requireCondition(result.changes, 'Only unused complimentary or free tickets can be voided here.');
}

export function checkIn(eventId, raw, source, undo = false) {
	const db = getDb();
	const code = String(raw).trim().replace(/^makerpass:/i, '').toLowerCase();
	return db.transaction(() => {
		const ticket = ticketByCode(code);
		requireCondition(ticket && ticket.event_id === eventId, 'Ticket does not match this event.');
		requireCondition(ticket.status === 'issued' && !ticket.refunding && getEvent(eventId).status !== 'canceled', 'Ticket is not valid for entry.');
		requireCondition(undo ? ticket.checked_in_at : !ticket.checked_in_at, undo ? 'No check-in to undo.' : 'Already checked in.');
		db.prepare('UPDATE tickets SET checked_in_at=?, source=? WHERE id=?')
			.run(undo ? null : new Date().toISOString(), undo ? null : source, ticket.id);
		db.prepare('INSERT INTO attendance_history(ticket_id,action,source) VALUES(?,?,?)')
			.run(ticket.id, undo ? 'undo' : 'check-in', source);
		return ticket.name;
	}).immediate();
}

// The attendee view never needs payment IDs, contact details or inactive pass codes.
export function memberTicketList(tickets, now = new Date().toISOString()) {
	const upcoming = [], history = [];
	for (const ticket of tickets) {
		if (ticket.status === 'void') continue;
		const { id, event_id, kind, title, location, starts_at, ends_at, status, price } = ticket;
		const active = ends_at > now && status !== 'refunded';
		const item = {
			id, event_id, kind, title, location, starts_at, ends_at, price,
			status: ticket.refunding ? 'Refund pending' : status === 'refunded' ? 'Refunded' :
				ticket.checked_in_at ? 'Attended' : status === 'reserved' ? 'Payment pending' :
					active ? 'Registered' : 'Ended'
		};
		if (active && status === 'issued' && !ticket.refunding) {
			item.code = ticket.code;
			item.cancelable = !price && !ticket.checked_in_at && starts_at > now;
		}
		if (active && status === 'reserved') item.resume = true;
		(active ? upcoming : history).push(item);
	}
	// attendeeTickets returns latest first. Put the next visit at the top.
	return { upcoming: upcoming.reverse(), history };
}
