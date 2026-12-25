import { notificationCount } from './notifications.js';
import { DateTime } from 'luxon';
import { adminDb, getDb, logDb, maintenanceDb } from '../database.js';
import { calendarRange } from '../access-log.js';
import { events } from './events.js';

export function directorReport(topic, days) {
	const timezone = adminDb.getTimezone();
	const now = DateTime.now().setZone(timezone);
	const first = now.startOf('day').minus({ days: days - 1 });
	const range = calendarRange(first.toISODate(), now.toISODate(), timezone);
	const report = { timezone, from: first.toISODate(), through: now.toISODate(), asOf: now.toISO() };
	const db = getDb();
	switch (topic) {
		case 'members':
			return { ...report, ...db.prepare(`SELECT COUNT(*) AS currentRecords,
				COUNT(*) FILTER (WHERE enabled=0) AS localHolds,
				COUNT(*) FILTER (WHERE subscription_status IN ('active','trialing')) AS activeOrTrialing,
				COUNT(*) FILTER (WHERE subscription_status='past_due') AS pastDue,
				COUNT(*) FILTER (WHERE cancel_at_period_end=1) AS ending,
				COUNT(*) FILTER (WHERE created_at >= ?) AS recordsAddedInPeriod
				FROM users WHERE archived_at IS NULL`).get(range.from),
				notificationRecipients: notificationCount() };
		case 'events': {
			const rows = events().filter(e => ['published','closed'].includes(e.status));
			const brief = ({id,title,kind,starts_at,capacity,booked,attended}) =>
				({ id,title,kind,starts_at,capacity,booked,attended });
			const past = rows.filter(e => e.ends_at <= now.toUTC().toISO() && e.ends_at >= first.toUTC().toISO());
			return { ...report, completed: past.length, checkIns: past.reduce((total,e) => total + e.attended,0),
				topByAttendance: past.sort((a,b) => b.attended - a.attended).slice(0,10).map(brief),
				nextEvents: rows.filter(e => e.starts_at > now.toUTC().toISO()).slice(0,10).map(brief) };
		}
		case 'operations': {
			const alerts = maintenanceDb.getAllMaintenanceAlerts();
			return { ...report, accessAttempts: logDb.counts(range),
				activeMachines: logDb.getAllActiveSessions().length,
				overdue: alerts.filter(a => a.isOverdue).length,
				dueSoon: alerts.filter(a => a.isWarning).length };
		}
	}
}
