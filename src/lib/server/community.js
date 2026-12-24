import { fail, redirect } from '@sveltejs/kit';
import { EventProblem } from './events.js';
import { getStripeClient } from './stripe.js';
import { settingsDb } from '../database.js';

export function paidCheckout() {
	return settingsDb.get('stripe_webhook_secret') && getStripeClient();
}

export async function action(fn) {
	let result;
	try {
		result = await fn();
	} catch (err) {
		if (err.status === 413) return fail(413, { error: 'Upload too large.' });
		if (err instanceof EventProblem) return fail(400, { error: err.message });
		console.error('Community operation failed', err.code || err.type || err.name);
		return fail(502, { error: 'Could not confirm the result. Check the current status before retrying.' });
	}
	if (result?.location) redirect(303, result.location);
	return result;
}
