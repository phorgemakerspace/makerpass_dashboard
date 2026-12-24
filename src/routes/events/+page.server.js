import { adminDb } from '$lib/database.js';
import { events, saveEvent } from '$lib/server/events.js';
import { action } from '$lib/server/community.js';

export function load() {
	return { events: events(), timezone: adminDb.getTimezone(), now: new Date().toISOString() };
}

export const actions = {
	create: ({ request }) => action(async () => ({ location: '/events/' + saveEvent(await request.formData()) }))
};
