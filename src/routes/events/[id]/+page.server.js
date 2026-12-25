import QRCode from 'qrcode';
import { createScanner, revokeScanner, scannerLinks } from '$lib/server/volunteer.js';
import { error } from '@sveltejs/kit';
import { adminDb, getDb } from '$lib/database.js';
import { getEvent, saveEvent, changeStatus, reserveSeat, checkIn, voidTicket, ticketByCode, EventProblem } from '$lib/server/events.js';
import { mailReady, sendTicket } from '$lib/server/mail.js';
import { action, paidCheckout } from '$lib/server/community.js';
import { getStripeClient } from '$lib/server/stripe.js';
import { refundTicket, settleCheckout, checkRefund } from '$lib/server/checkout.js';

export function load({ params, url }) {
	const id = Number(params.id);
	const event = getEvent(id);
	if (!event) error(404, 'Event not found');
	const db = getDb();
	return {
		event, scanners: scannerLinks(id), canInvite: event.ends_at > new Date().toISOString(),
		timezone: adminDb.getTimezone(), publicUrl: url.origin + '/community/' + id,
		mailReady: mailReady(), payments: !!paidCheckout(),
		members: db.prepare('SELECT id,name,email FROM users WHERE archived_at IS NULL ORDER BY name').all(),
		tickets: db.prepare('SELECT * FROM ticket_state WHERE event_id=? ORDER BY name COLLATE NOCASE').all(id)
	};
}

function handle(fn) {
	return ({ params, request, url }) => action(async () => {
		const id = Number(params.id);
		if (!getEvent(id)) throw new EventProblem('Event not found.');
		const data = await request.formData();
		return fn(id, data, data.get('code'), url.origin);
	});
}

export const actions = {
	invite: handle(async (id, data, code, origin) => {
		const scanner = createScanner(id, data.get('label'));
		const link = origin + '/check-in#' + scanner.token;
		const qr = await QRCode.toDataURL(link, { width: 360, margin: 3 });
		return { scanner: { id: scanner.id, link, qr } };
	}),
	revoke: handle((id, data) => {
		revokeScanner(id, Number(data.get('scanner')));
		return { message: 'Volunteer access revoked.' };
	}),
	edit: handle((id, data) => {
		saveEvent(data, id, !!paidCheckout());
		return { message: 'Event saved.' };
	}),
	status: handle((id, data) => {
		const status = data.get('status');
		if (status === 'published' && getEvent(id).price && !paidCheckout()) throw new EventProblem('Configure Stripe and its webhook before publishing paid tickets.');
		changeStatus(id, status);
		return { message: 'Event ' + status + '.' };
	}),
	issue: handle((id, data) => {
		const ticket = reserveSeat(id, { name: data.get('name'), email: data.get('email'), memberId: Number(data.get('member')) }, true);
		return { message: 'Ticket issued to ' + ticket.name + '.', code: ticket.code };
	}),
	scan: handle((id, data, code) => {
		const undo = data.get('undo') === 'yes';
		const name = checkIn(id, code, 'staff', undo);
		return { message: (undo ? 'Removed check-in for ' : 'Checked in ') + name + '.' };
	}),
	void: handle((id, data, code) => {
		voidTicket(id, code);
		return { message: 'Ticket voided. Seat released.' };
	}),
	refund: handle(async (id, data, code) => {
		if (data.get('confirm') !== 'yes') throw new EventProblem('Confirm the full refund.');
		const status = await refundTicket(getStripeClient(), id, code);
		return { message: 'Stripe refund · ' + status };
	}),
	send: handle(async (id, data, code) => {
		const ticket = ticketByCode(code);
		if (ticket?.event_id !== id || ticket.refunding || ticket.status !== 'issued') throw new EventProblem('No issued ticket.');
		await sendTicket(ticket, getEvent(id));
		return { message: 'Ticket emailed to ' + ticket.email + '.' };
	}),
	checkRefund: handle(async (id, data, code) => {
		const status = await checkRefund(getStripeClient(), id, code);
		return { message: 'Stripe refund · ' + status };
	}),
	reconcile: handle(async (id, data, code) => {
		const ticket = ticketByCode(code);
		const stripe = getStripeClient();
		if (!stripe || ticket?.event_id !== id || !ticket.checkout_id) throw new EventProblem('Checkout unavailable.');
		const session = await stripe.checkout.sessions.retrieve(ticket.checkout_id);
		await settleCheckout(session);
		return { message: 'Checkout · ' + session.status };
	})
};
