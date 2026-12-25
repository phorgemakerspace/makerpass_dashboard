import { adminDb } from '$lib/database.js';
import { attendeeTickets, events, memberTicketList, publicEvent } from '$lib/server/events.js';
import { portalSession } from '$lib/server/portal.js';

export function load({ cookies }) {
	const session = portalSession(cookies);
	const tickets = session ? attendeeTickets(session.email, session.member?.id ?? null) : [];
	const bookings = new Map(memberTicketList(tickets).upcoming.map(ticket => [ticket.event_id, ticket.status]));
	return {
		events: events(true).map(event => ({ ...publicEvent(event), booking: bookings.get(event.id) })),
		timezone: adminDb.getTimezone()
	};
}
