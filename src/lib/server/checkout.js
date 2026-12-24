import { randomUUID } from 'node:crypto';
import { getDb } from '../database.js';
import { EventProblem, getEvent, reserveSeat, ticketByCode } from './events.js';
import { mailReady, sendTicket } from './mail.js';
import { stripeId } from './stripe.js';

export async function register(eventId, attendee, stripe, origin, guest = false) {
	const db = getDb();
	const event = getEvent(eventId);
	if (event?.price && !stripe) throw new EventProblem('Paid registration is unavailable.');
	const ticket = reserveSeat(eventId, attendee);
	if (!ticket.price) {
		if (mailReady()) await sendTicket(ticket, event).catch(() => {});
		return '/pass/' + ticket.code;
	}

	try {
		const session = await stripe.checkout.sessions.create({
			mode: 'payment', payment_method_types: ['card'], customer_email: ticket.email,
			line_items: [{ quantity: 1, price_data: {
				currency: 'usd', unit_amount: ticket.price, product_data: { name: event.title }
			} }],
			metadata: { makerpass_ticket: String(ticket.id) },
			payment_intent_data: { metadata: { makerpass_ticket: String(ticket.id) } },
			expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
			success_url: origin + (guest ? '/community/' + eventId : '/account') + '?checkout={CHECKOUT_SESSION_ID}',
			cancel_url: origin + (guest ? '/community/' + eventId : '/account')
		}, { idempotencyKey: 'event-' + ticket.code });
		db.prepare('UPDATE tickets SET checkout_id=? WHERE id=?').run(session.id, ticket.id);
		return session.url;
	} catch {
		// No checkout URL was delivered. A session without a local match cannot issue a pass.
		db.prepare("UPDATE tickets SET status='void' WHERE id=? AND checkout_id IS NULL").run(ticket.id);
		throw new EventProblem('Checkout could not start. Try registering again.');
	}
}

export async function settleCheckout(session) {
	const db = getDb();
	const ticket = db.prepare("SELECT * FROM tickets WHERE checkout_id=? AND status='reserved'").get(session.id);
	if (!ticket || session.mode !== 'payment' || session.metadata?.makerpass_ticket !== String(ticket.id)) return;
	if (session.status === 'expired') {
		db.prepare("UPDATE tickets SET status='void' WHERE id=? AND status='reserved'").run(ticket.id);
		return;
	}
	if (session.status !== 'complete' || session.payment_status !== 'paid' ||
		session.amount_total !== ticket.price || session.currency !== 'usd' || !session.payment_intent) return;
	const payment = stripeId(session.payment_intent);
	if (!payment) return;
	const result = db.prepare(`UPDATE tickets SET payment_id=@payment,
		status=CASE WHEN EXISTS (SELECT 1 FROM ticket_refunds WHERE payment_id=@payment AND completed=1)
			THEN 'refunded' ELSE 'issued' END
		WHERE id=@id AND status='reserved' RETURNING status`).get({ payment, id: ticket.id });
	if (result?.status === 'issued' && mailReady()) await sendTicket(ticket, getEvent(ticket.event_id)).catch(() => {});
}

// Stripe can deliver charge.refunded before checkout.session.completed.
export function recordRefund(charge) {
	const payment = stripeId(charge.payment_intent);
	if (!charge.refunded || !payment) return;
	const db = getDb();
	db.transaction(() => {
		const result = db.prepare("UPDATE tickets SET status='refunded' WHERE payment_id=?").run(payment);
		if (result.changes || charge.metadata?.makerpass_ticket) {
			db.prepare('INSERT OR REPLACE INTO ticket_refunds(payment_id,completed) VALUES (?,1)').run(payment);
		}
	}).immediate();
}

function applyRefund(ticket, attempt, refund) {
	if (refund.status === 'succeeded') {
		recordRefund({ refunded: true, payment_intent: ticket.payment_id });
	} else if (['failed','canceled'].includes(refund.status)) {
		getDb().prepare('DELETE FROM ticket_refunds WHERE attempt=? AND completed=0').run(attempt);
	}
	return refund.status;
}

export async function refundTicket(stripe, eventId, code) {
	const db = getDb();
	const ticket = ticketByCode(code);
	if (!stripe || !ticket || ticket.event_id !== eventId || !ticket.payment_id || ticket.checked_in_at ||
		ticket.status !== 'issued') throw new EventProblem('Only unused paid tickets can be refunded.');
	const attempt = randomUUID();
	// Block admission and duplicate requests before waiting on Stripe.
	const claimed = db.prepare(`INSERT OR IGNORE INTO ticket_refunds(payment_id,attempt)
		SELECT payment_id,? FROM tickets WHERE id=? AND status='issued' AND checked_in_at IS NULL`)
		.run(attempt, ticket.id);
	if (!claimed.changes) throw new EventProblem('Ticket changed or refund already pending.');
	const refund = await stripe.refunds.create({
		payment_intent: ticket.payment_id, amount: ticket.price, metadata: { makerpass_attempt: attempt }
	}, { idempotencyKey: 'refund-ticket-' + attempt });
	return applyRefund(ticket, attempt, refund);
}

export async function checkRefund(stripe, eventId, code) {
	const ticket = ticketByCode(code);
	if (!stripe || !ticket?.refunding || ticket.event_id !== eventId) throw new EventProblem('No pending refund.');
	const { attempt } = getDb().prepare('SELECT attempt FROM ticket_refunds WHERE payment_id=?').get(ticket.payment_id);
	for await (const refund of stripe.refunds.list({ payment_intent: ticket.payment_id })) {
		if (refund.metadata?.makerpass_attempt === attempt) return applyRefund(ticket, attempt, refund);
	}
	throw new EventProblem('No matching refund confirmed. Check this payment in Stripe before taking further action.');
}
