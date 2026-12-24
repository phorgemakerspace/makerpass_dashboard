import { adminDb } from '$lib/database.js';
import { events, publicEvent } from '$lib/server/events.js';

export function load() {
	return { events: events(true).map(publicEvent), timezone: adminDb.getTimezone() };
}
