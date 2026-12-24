import { allowGuest, portalSession } from '$lib/server/portal.js';
import { error, redirect } from '@sveltejs/kit';
import { adminDb, getDb } from '$lib/database.js';
import { getEvent, publicEvent, EventProblem } from '$lib/server/events.js';
import { mailReady } from '$lib/server/mail.js';
import { register, settleCheckout } from '$lib/server/checkout.js';
import { action, paidCheckout } from '$lib/server/community.js';


export async function load({ params, cookies, url }) {
	const event = publicEvent(getEvent(Number(params.id)));
	if (!event || event.status === 'draft') error(404, 'Event unavailable');
	const checkout = url.searchParams.get('checkout');
	if (checkout) {
		const db = getDb();
		const booked = () => db.prepare('SELECT code,status FROM ticket_state WHERE event_id=? AND checkout_id=? AND refunding=0').get(event.id, checkout);
		const order = booked();
		if (order?.status === 'reserved' && paidCheckout()) {
			try { await settleCheckout(await paidCheckout().checkout.sessions.retrieve(checkout)); }
			catch { /* Wait for the webhook. */ }
		}
		const result = booked();
		if (result?.status === 'issued') redirect(303, '/pass/' + result.code);
		if (result?.status === 'reserved') return { event, timezone: adminDb.getTimezone(), processing: true };
	}
	const session = portalSession(cookies);
	const ticket = session && getDb().prepare(`SELECT code,status FROM ticket_state WHERE event_id=? AND refunding=0 AND
		(member_id=? OR (member_id IS NULL AND email=?)) AND status IN ('issued','reserved')`)
		.get(event.id, session.member?.id ?? null, session.email);
	return {
		event, timezone: adminDb.getTimezone(), ticket, mail: mailReady(), name: session?.member?.name, email: session?.email,
		open: event.status === 'published' && event.ends_at > new Date().toISOString()
	};
}

export const actions = {
	register: ({ params, request, cookies, url, getClientAddress }) => action(async () => {
		const session = portalSession(cookies);
		if (!session && mailReady()) throw new EventProblem('Sign in before registering.');
		if (!session && !allowGuest(getClientAddress())) throw new EventProblem('Too many requests. Try again in ten minutes.');
		const data = await request.formData();
		const attendee = { memberId: session?.member?.id, name: data.get('name'), email: session?.email || data.get('email') };
		const event = getEvent(Number(params.id));
		if (!event || event.price !== Number(data.get('price'))) throw new EventProblem('Refresh to review the new price.');
		return { location: await register(event.id, attendee, paidCheckout(), url.origin, !session) };
	})
};
