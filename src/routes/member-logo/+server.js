import { error } from '@sveltejs/kit';
import { settingsDb } from '$lib/database.js';

export function GET() {
	const logo = settingsDb.get('member_logo');
	if (!logo) error(404, 'No member logo configured.');
	return new Response(logo, {
		headers: {
			'Content-Type': 'image/webp',
			'X-Content-Type-Options': 'nosniff',
			'Cache-Control': 'public, max-age=3600'
		}
	});
}
