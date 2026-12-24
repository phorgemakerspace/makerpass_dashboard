import { qrAccess } from '$lib/server/qr-access.js';
import { userDb, resourceDb, logDb, maintenanceDb, adminDb } from '$lib/database.js';

export async function load() {
	const users = userDb.getAll().filter(user => !user.archived_at);
	const resources = resourceDb.getAll();
	for (const r of resources) {
		if (r.qr_access) r.connection_status = qrAccess.online(r.resource_id) ? 'online' : 'offline';
	}
	const recentLogs = logDb.getAll({ limit: 10, attemptsOnly: true });
	const activeSessions = logDb.getAllActiveSessions();
	const maintenanceAlerts = maintenanceDb.getAllMaintenanceAlerts();
	
	// Count resources by type
	const doors = resources.filter(r => r.type === 'door').length;
	const machines = resources.filter(r => r.type === 'machine').length;
	const onlineResources = resources.filter(r => r.connection_status === 'online').length;
	
	const { granted: successfulToday, denied: failedToday } = logDb.stats();

	// Get timezone setting
	const timezone = adminDb.getTimezone();

	return {
		stats: {
			totalUsers: users.length,
			totalResources: resources.length,
			doors,
			machines,
			onlineResources,
			successfulToday,
			failedToday,
			activeSessions: activeSessions.length
		},
		resources,
		recentLogs,
		activeSessions,
		maintenanceAlerts,
		timezone
	};
}
