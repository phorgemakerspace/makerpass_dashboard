import { sessionDb } from '$lib/database.js';
import { redirect } from '@sveltejs/kit';

export async function POST({ cookies }) {
	sessionDb.revoke(cookies.get('session'));
	cookies.delete('session', { path: '/' });
	throw redirect(303, '/login');
}
