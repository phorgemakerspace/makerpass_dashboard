import { json } from '@sveltejs/kit';
import { directorReport } from '$lib/server/director.js';
import { authorized } from '$lib/server/service-auth.js';

export function GET({ request, url }) {
	if (!authorized(request, process.env.DIRECTOR_TOKEN)) return json({ error: 'Director authorization required' }, { status: 401 });
	const topic = url.searchParams.get('topic');
	const days = Number(url.searchParams.get('days') ?? 30);
	if (!['members','events','operations'].includes(topic) || !Number.isInteger(days) || days < 1 || days > 366)
		return json({ error: 'Invalid report or period' }, { status: 400 });
	return json(directorReport(topic, days), { headers: { 'cache-control': 'private, no-store' } });
}
