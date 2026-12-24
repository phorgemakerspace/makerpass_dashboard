import { error } from '@sveltejs/kit';
import { logDb, getDb, resourceDb, adminDb } from '$lib/database.js';
import { calendarRange } from '$lib/access-log.js';

export function load({ url }) {
	const params = url.searchParams;
	const timezone = adminDb.getTimezone();
	const resourceId = params.get('resource');
	const userId = params.get('user');
	const startDate = params.get('start_date');
	const endDate = params.get('end_date');
	const limit = Number(params.get('limit') || 50);
	const number = Number(params.get('page') || 1);
	if (![25, 50, 100, 200].includes(limit) || !Number.isSafeInteger(number * limit) ||
		!Number.isInteger(number) || number < 1) error(400, 'Invalid page or limit');
	let range;
	try {
		range = calendarRange(startDate, endDate, timezone);
	} catch {
		error(400, 'Invalid date filter');
	}
	const filters = { resourceId, userId, ...range };
	const logs = logDb.getAll({ ...filters, limit: limit + 1, offset: (number - 1) * limit });
	function link(page) {
		const query = new URLSearchParams(params);
		query.set('page', String(page));
		return '/logs?' + query;
	}
	return {
		logs: logs.slice(0, limit), counts: logDb.counts(filters), number,
		previous: number > 1 ? link(number - 1) : null, next: logs.length > limit ? link(number + 1) : null,
		users: getDb().prepare('SELECT id, name FROM users ORDER BY name').all(),
		resources: resourceDb.getAll(), timezone,
		filters: { resourceId, userId, startDate, endDate, limit }
	};
}
