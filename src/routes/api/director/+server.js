import { json } from '@sveltejs/kit';
import { directorReport } from '$lib/server/director.js';
import { authorized } from '$lib/server/service-auth.js';
import { notificationPage } from '$lib/server/notifications.js';

export function GET({ request, url }) {
	const topic = url.searchParams.get('topic');
	const headers = { 'cache-control': 'private, no-store' };
	if (topic === 'notification_emails') {
		const secret = process.env.NOTIFICATION_EMAILS_TOKEN;
		if (!authorized(request, secret) || secret === process.env.DIRECTOR_TOKEN || secret === process.env.SCANNER_TOKEN)
			return json({ error: 'Notification list authorization required' }, { status: 401, headers });
		const page = notificationPage(url.searchParams.get('cursor'));
		if (!page) return json({ error: 'Restart the export with no cursor.' }, { status: 409, headers });
		return json(page, { headers });
	}
	if (!authorized(request, process.env.DIRECTOR_TOKEN)) return json({ error: 'Director authorization required' }, { status: 401 });
	const days = Number(url.searchParams.get('days') ?? 30);
	if (!['members','events','operations'].includes(topic) || !Number.isInteger(days) || days < 1 || days > 366)
		return json({ error: 'Invalid report or period' }, { status: 400 });
	return json(directorReport(topic, days), { headers });
}
