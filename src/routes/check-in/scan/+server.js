import { json } from '@sveltejs/kit';
import { EventProblem } from '$lib/server/events.js';
import { volunteerCheckIn } from '$lib/server/volunteer.js';

function respond(request, code) {
	const token = request.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
	try {
		const result = volunteerCheckIn(token, code);
		if (!result) return json({ error: 'This link is invalid, expired or revoked. Ask staff for a new link.' }, { status: 401 });
		return json(result);
	} catch (err) {
		if (err instanceof EventProblem) return json({ error: err.message }, { status: 409 });
		throw err;
	}
}

export function GET({ request }) {
	return respond(request, null);
}

export async function POST({ request }) {
	const body = await request.json().catch(() => null);
	if (typeof body?.code !== 'string') return json({ error: 'Ticket code required.' }, { status: 400 });
	return respond(request, body.code);
}
