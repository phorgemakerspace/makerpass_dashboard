import QRCode from 'qrcode';
import { error } from '@sveltejs/kit';
import { adminDb } from '$lib/database.js';
import { ticketByCode, getEvent } from '$lib/server/events.js';

export async function load({ params }) {
	const ticket = ticketByCode(params.code);
	if (!ticket || ticket.refunding || ticket.status !== 'issued') error(404, 'Ticket unavailable');
	const event = getEvent(ticket.event_id);
	return {
		name: ticket.name, checked: !!ticket.checked_in_at, code: ticket.code,
		event: { title: event.title, starts_at: event.starts_at, location: event.location }, timezone: adminDb.getTimezone(),
		qr: await QRCode.toDataURL('makerpass:' + ticket.code, { width: 360, margin: 3 })
	};
}
