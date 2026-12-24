import { publicPages } from '$lib/public.js';
import { branding } from '$lib/server/branding.js';

export function load({ route }) {
	if (route.id === '/login' || route.id === '/setup') return {};
	return branding(publicPages.has(route.id) || route.id === '/settings');
}
