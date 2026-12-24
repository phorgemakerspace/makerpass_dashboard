import { publicPages } from '$lib/public.js';
import { json, redirect } from '@sveltejs/kit';
import { adminDb, sessionDb } from '$lib/database.js';

// These endpoints authenticate devices or verify Stripe signatures themselves.
const integrations = new Set(['/api/access', '/api/resource', '/webhooks/stripe', '/api/check-in', '/api/director', '/api/lms']);

export function handle({ event, resolve }) {
	const route = event.route.id;
	if (!route || route === '/member-logo' || integrations.has(route)) return resolve(event);
	if (publicPages.has(route)) {
		if (adminDb.needsSetup()) redirect(303, '/setup');
		event.setHeaders({ 'cache-control': 'private, no-store', 'referrer-policy': 'same-origin' });
		return resolve(event);
	}

	// Run before page loads AND form actions, including client-side data requests.
	if (route === '/setup') {
		if (!adminDb.needsSetup()) redirect(303, '/login');
	} else if (route === '/api/users') {
		if (!sessionDb.isValid(event.cookies.get('session'))) {
			return json({ error: 'Sign in required' }, { status: 401 });
		}
	} else {
		if (adminDb.needsSetup()) redirect(303, '/setup');
		const signedIn = sessionDb.isValid(event.cookies.get('session'));
		if (route === '/login') {
			if (signedIn) redirect(303, '/');
		} else if (!signedIn) {
			redirect(303, '/login');
		}
	}

	event.setHeaders({ 'cache-control': 'private, no-store' });
	return resolve(event);
}
