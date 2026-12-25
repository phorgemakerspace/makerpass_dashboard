import { getDb } from '$lib/database.js';
import { setConsent } from '$lib/server/notifications.js';

export const actions = {
	default: ({ params }) => {
		const sub = getDb().prepare('SELECT email FROM subscriptions WHERE token=?').get(params.token);
		if (sub) setConsent(sub.email, false, 'unsubscribe link');
		return { done: true };
	}
};
