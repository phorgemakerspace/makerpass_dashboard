import { adminDb } from '$lib/database.js';
import { authenticated } from '$lib/server/community.js';
import { portalSession } from '$lib/server/portal.js';
import { getStripeClient } from '$lib/server/stripe.js';
import { attendeeTickets, EventProblem, memberTicketList, voidTicket } from '$lib/server/events.js';
import { settleCheckout } from '$lib/server/checkout.js';

function ownTicket(session, id) {
	const ticket = attendeeTickets(session.email, session.member?.id ?? null).find(t => t.id === id);
	if (!ticket) throw new EventProblem('Ticket unavailable.');
	return ticket;
}

export async function load({ cookies, url }) {
	const session = portalSession(cookies);
	if (!session) return { signedIn: false };
	const { email, member } = session;
	const stripe = getStripeClient();
	let tickets = attendeeTickets(email, member?.id ?? null);
	const checkout = url.searchParams.get('checkout');
	if (stripe && checkout && tickets.some(t => t.status === 'reserved' && t.checkout_id === checkout)) {
		try {
			await settleCheckout(await stripe.checkout.sessions.retrieve(checkout));
			tickets = attendeeTickets(email, member?.id ?? null);
		} catch { /* The signed webhook can still fulfill the order. */ }
	}
	return { signedIn: true, timezone: adminDb.getTimezone(), ...memberTicketList(tickets) };
}

export const actions = {
	cancel: authenticated((session, data) => {
		const ticket = ownTicket(session, Number(data.get('id')));
		if (ticket.starts_at <= new Date().toISOString()) throw new EventProblem('Registration has ended.');
		voidTicket(ticket.event_id, ticket.code);
		return { message: 'Registration canceled.' };
	}),
	resume: authenticated(async (session, data) => {
		const ticket = ownTicket(session, Number(data.get('id')));
		const stripe = getStripeClient();
		if (!stripe || ticket.status !== 'reserved' || !ticket.checkout_id) throw new EventProblem('Payment unavailable.');
		const checkout = await stripe.checkout.sessions.retrieve(ticket.checkout_id);
		if (checkout.status === 'open') return { location: checkout.url };
		await settleCheckout(checkout);
		return { message: 'Payment status refreshed.' };
	})
};
