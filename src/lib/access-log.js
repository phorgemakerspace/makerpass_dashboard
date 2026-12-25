import { DateTime } from 'luxon';

const legacyReasons = new Map(Object.entries({
	granted: 'Access granted', denied: 'Access denied', invalid_rfid: 'Unknown credential',
	access_not_permitted: 'Access not granted for this resource', invalid_resource: 'Resource not found',
	server_error: 'Server error', 'Resource disabled': 'Resource is currently disabled',
	'Unknown RFID': 'Unknown credential', 'User disabled': 'User account is currently disabled',
	'No permission': 'Access not granted for this resource'
}));

// SQLite CURRENT_TIMESTAMP is UTC. Use half-open local calendar windows so
// midnight and the 23/25-hour days around DST work identically everywhere.
export function calendarRange(start, end, zone) {
	function boundary(value, days) {
		if (!value) return null;
		const date = DateTime.fromISO(value, { zone });
		if (!date.isValid || date.toISODate() !== value) throw new RangeError('Invalid calendar date');
		return date.plus({ days }).startOf('day').toUTC().toFormat('yyyy-MM-dd HH:mm:ss');
	}
	return { from: boundary(start, 0), until: boundary(end, 1) };
}

function selection(filters) {
	const conditions = [], params = [];
	for (const [predicate, value] of [
		['al.resource_id = ?', filters.resourceId], ['al.user_id = ?', filters.userId],
		['al.timestamp >= ?', filters.from], ['al.timestamp < ?', filters.until],
		['al.success = ?', filters.success]
	]) {
		if (value != null && value !== '') {
			conditions.push(predicate);
			params.push(value);
		}
	}
	// End events are audit records, including legacy records with success=1.
	if (filters.attemptsOnly) conditions.push('(al.session_start IS NOT NULL OR al.session_end IS NULL)');
	if (filters.active) conditions.push('al.session_start IS NOT NULL AND al.session_end IS NULL');
	return { where: conditions.length ? 'WHERE ' + conditions.join(' AND ') : '', params };
}

export function readLogs(db, filters) {
	const { where, params } = selection(filters);
	return db.prepare(`
		SELECT al.id, al.user_id, CASE WHEN al.access_method IN ('qr','static_qr') THEN al.access_method ELSE 'legacy' END access_method, al.success, al.reason, al.session_id,
			al.session_start, al.session_end, al.timestamp,
			CASE WHEN al.session_start IS NOT NULL THEN al.usage_minutes ELSE 0 END AS usage_minutes,
			COALESCE(u.name, al.user_name) AS user_name, u.email AS user_email,
			r.resource_id, r.name AS resource_name, r.type AS resource_type
		FROM access_logs al JOIN resources r ON r.id = al.resource_id
		LEFT JOIN users u ON u.id = al.user_id
		${where} ORDER BY al.timestamp DESC, al.id DESC LIMIT ? OFFSET ?
	`).all(...params, filters.limit ?? 100, filters.offset ?? 0).map(log => ({
		...log,
		reason: legacyReasons.get(log.reason) || (log.reason || '').replace(/RFID( card)?/gi,'credential'),
		outcome: !log.session_start && log.session_end ? 'Ended' : log.success ? 'Granted' : 'Denied'
	}));
}

export function countAttempts(db, filters) {
	const { where, params } = selection({ ...filters, attemptsOnly: true });
	return db.prepare(`
		SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE success=1) AS granted,
			COUNT(*) FILTER (WHERE success=0) AS denied FROM access_logs al ${where}
	`).get(...params);
}
