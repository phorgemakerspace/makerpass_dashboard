import { json } from '@sveltejs/kit';
import { authorized } from '$lib/server/service-auth.js';
import { checkIn, EventProblem } from '$lib/server/events.js';

export async function POST({ request }) {
	if (!authorized(request, process.env.SCANNER_TOKEN)) return json({ error: 'Scanner authorization required' }, { status: 401 });
	try {
		const { event_id, code } = await request.json();
		const name = checkIn(Number(event_id), code, 'scanner');
		return json({ checked_in: true, name });
	} catch (err) {
		if (err instanceof EventProblem) return json({ checked_in: false, error: err.message }, { status: 409 });
		return json({ error: 'Invalid scan' }, { status: 400 });
	}
}
