import { qrAccess, pairController, displayOrigin } from '$lib/server/qr-access.js';
import { error, fail } from '@sveltejs/kit';
import { action } from '$lib/server/community.js';
import { configureTraining, machineTraining, updateTraining } from '$lib/server/training.js';
import QRCode from 'qrcode';
import { recentJobs } from '$lib/server/jobs.js';
import { getDb, resourceDb, maintenanceDb, adminDb, logDb } from '$lib/database.js';

export async function load({ params, url }) {
	const resource = resourceDb.getByResourceId(params.resource_id);
	
	if (!resource) {
		throw error(404, 'Resource not found');
	}
	
	// Get maintenance intervals for this resource
	const maintenanceIntervals = resourceDb.getMaintenanceIntervals(resource.id);
	
	// Get maintenance status (progress calculations) for each interval
	const maintenanceStatus = maintenanceDb.getMaintenanceStatus(resource.id);
	
	// Merge status data with interval data
	const intervalsWithStatus = maintenanceIntervals.map(interval => {
		const status = maintenanceStatus.find(s => s.interval_id === interval.id);
		return {
			...interval,
			isWarning: status?.isWarning || false,
			remainingMinutes: status?.remainingMinutes,
			progress: status?.progress || 0,
			isOverdue: status?.isOverdue || false,
			nextDue: status?.nextDue || null
		};
	});
	
	// Get recent maintenance events
	const maintenanceEvents = resourceDb.getMaintenanceEvents(resource.id, 10);
	
	// Get recent access logs
	const accessLogs = logDb.getAll({ resourceId: resource.id, limit: 20 });
	
	// Get timezone setting
	const timezone = adminDb.getTimezone();
	
	if (resource.qr_access) resource.connection_status = qrAccess.online(resource.resource_id) ? 'online' : 'offline';
	const link = resource.manual_usage || resource.static_access
		? (displayOrigin() || url.origin) + '/use/' + resource.resource_id : null;
	return {
		paired: !!getDb().prepare('SELECT 1 FROM qr_controllers WHERE resource_id=?').get(resource.id),
		socket: displayOrigin() ? displayOrigin().replace(/^http/,'ws') + '/ws' : null,
		link, qr: link ? await QRCode.toDataURL(link, { width: 600 }) : null,
		jobs: recentJobs(resource.id),
		training: machineTraining(resource),
		resource,
		maintenanceIntervals: intervalsWithStatus,
		maintenanceEvents,
		accessLogs,
		stats: resource.type === 'door' ? logDb.stats(resource.id) : null,
		timezone
	};
}

export const actions = {
	pair: ({params}) => {
		const secret = pairController(params.resource_id);
		if (!secret) return fail(409,{error:'Wait for pending commands and end the session on the connected controller before pairing.'});
		return { secret };
	},
	requirement: ({ params, request }) => action(async () =>
		configureTraining(params.resource_id, await request.formData())),
	training: ({ params, request }) => action(async () =>
		updateTraining({ machineKey: params.resource_id }, await request.formData())),
	voidJob: async ({ request, params }) => {
		const data = await request.formData();
		const result = getDb().prepare(`UPDATE machine_jobs SET voided_at=CURRENT_TIMESTAMP WHERE id=? AND
			resource_id=(SELECT id FROM resources WHERE resource_id=?) AND voided_at IS NULL`)
			.run(Number(data.get('id')), params.resource_id);
		return result.changes ? { success: true, message: 'Job removed from usage totals.' } : fail(409, { error: 'Job unavailable.' });
	},
	createMaintenanceInterval: async ({ request, params }) => {
		const data = await request.formData();
		const resource = resourceDb.getByResourceId(params.resource_id);
		
		if (!resource) {
			return fail(404, { error: 'Resource not found' });
		}

		const name = data.get('name');
		const description = data.get('description');
		const intervalType = data.get('interval_type');
		const intervalValue = parseInt(data.get('interval_value'));
		const intervalUnit = data.get('interval_unit');
		const warningThreshold = parseInt(data.get('warning_threshold')) || 0;

		if (!name || !intervalType || !intervalValue || !intervalUnit) {
			return fail(400, { error: 'Missing required fields' });
		}

		// Convert to minutes based on unit
		let valueInMinutes = intervalValue;
		let warningInMinutes = 0; // Default to 0 (no warning)
		
		if (intervalUnit === 'hours') {
			valueInMinutes = intervalValue * 60;
			if (warningThreshold > 0) {
				warningInMinutes = warningThreshold * 60;
			}
		} else if (intervalUnit === 'days') {
			valueInMinutes = intervalValue * 60 * 24;
			if (warningThreshold > 0) {
				warningInMinutes = warningThreshold * 60 * 24;
			}
		} else if (intervalUnit === 'weeks') {
			valueInMinutes = intervalValue * 60 * 24 * 7;
			if (warningThreshold > 0) {
				warningInMinutes = warningThreshold * 60 * 24 * 7;
			}
		} else if (intervalUnit === 'months') {
			valueInMinutes = intervalValue * 60 * 24 * 30; // Approximate month as 30 days
			if (warningThreshold > 0) {
				warningInMinutes = warningThreshold * 60 * 24 * 30;
			}
		} else {
			// For minutes or default case
			if (warningThreshold > 0) {
				warningInMinutes = warningThreshold;
			}
		}

		try {
			maintenanceDb.createInterval({
				resource_id: resource.id,
				name,
				description,
				interval_type: intervalType,
				interval_value: valueInMinutes,
				warning_threshold: warningInMinutes,
				display_unit: intervalUnit // Store the user's preferred unit
			});

			return { success: true, message: 'Maintenance interval created successfully' };
		} catch (err) {
			console.error('Error creating maintenance interval:', err);
			return fail(500, { error: 'Failed to create maintenance interval' });
		}
	},

	updateMaintenanceInterval: async ({ request, params }) => {
		const data = await request.formData();
		const resource = resourceDb.getByResourceId(params.resource_id);
		
		if (!resource) {
			return fail(404, { error: 'Resource not found' });
		}

		const id = parseInt(data.get('id'));
		const name = data.get('name');
		const description = data.get('description');
		const intervalType = data.get('interval_type');
		const intervalValue = parseInt(data.get('interval_value'));
		const intervalUnit = data.get('interval_unit');
		const warningThreshold = parseInt(data.get('warning_threshold')) || 0;

		if (!id || !name || !intervalType || !intervalValue || !intervalUnit) {
			return fail(400, { error: 'Missing required fields' });
		}

		// Convert to minutes based on unit
		let valueInMinutes = intervalValue;
		let warningInMinutes = 0; // Default to 0 (no warning)
		
		if (intervalUnit === 'hours') {
			valueInMinutes = intervalValue * 60;
			if (warningThreshold > 0) {
				warningInMinutes = warningThreshold * 60;
			}
		} else if (intervalUnit === 'days') {
			valueInMinutes = intervalValue * 60 * 24;
			if (warningThreshold > 0) {
				warningInMinutes = warningThreshold * 60 * 24;
			}
		} else if (intervalUnit === 'weeks') {
			valueInMinutes = intervalValue * 60 * 24 * 7;
			if (warningThreshold > 0) {
				warningInMinutes = warningThreshold * 60 * 24 * 7;
			}
		} else if (intervalUnit === 'months') {
			valueInMinutes = intervalValue * 60 * 24 * 30; // Approximate month as 30 days
			if (warningThreshold > 0) {
				warningInMinutes = warningThreshold * 60 * 24 * 30;
			}
		} else {
			// For minutes or default case
			if (warningThreshold > 0) {
				warningInMinutes = warningThreshold;
			}
		}

		try {
			maintenanceDb.updateInterval(id, {
				name,
				description,
				interval_type: intervalType,
				interval_value: valueInMinutes,
				warning_threshold: warningInMinutes,
				display_unit: intervalUnit // Store the user's preferred unit
			});

			return { success: true, message: 'Maintenance interval updated successfully' };
		} catch (err) {
			console.error('Error updating maintenance interval:', err);
			return fail(500, { error: 'Failed to update maintenance interval' });
		}
	},

	deleteMaintenanceInterval: async ({ request, params }) => {
		const data = await request.formData();
		const resource = resourceDb.getByResourceId(params.resource_id);
		
		if (!resource) {
			return fail(404, { error: 'Resource not found' });
		}

		const id = parseInt(data.get('id'));

		if (!id) {
			return fail(400, { error: 'Missing interval ID' });
		}

		try {
			maintenanceDb.deleteInterval(id);
			return { success: true, message: 'Maintenance interval deleted successfully' };
		} catch (err) {
			console.error('Error deleting maintenance interval:', err);
			return fail(500, { error: 'Failed to delete maintenance interval' });
		}
	},

	logMaintenance: async ({ request, params }) => {
		const resource = resourceDb.getByResourceId(params.resource_id);
		
		if (!resource) {
			return fail(404, { error: 'Resource not found' });
		}

		const formData = await request.formData();
		const intervalId = formData.get('interval_id');
		const maintenanceType = formData.get('maintenance_type');
		const notes = formData.get('notes');
		const performedBy = formData.get('performed_by');

		if (!maintenanceType || !notes) {
			return fail(400, { error: 'Maintenance type and notes are required' });
		}

		try {
			// Get interval name if interval_id is provided
			let intervalName = null;
			if (intervalId) {
				const intervals = resourceDb.getMaintenanceIntervals(resource.id);
				const interval = intervals.find(i => i.id === parseInt(intervalId));
				intervalName = interval?.name;
			}

			// Log the maintenance event using maintenanceDb
			maintenanceDb.createMaintenanceEvent({
				resource_id: resource.id,
				interval_id: intervalId ? parseInt(intervalId) : null,
				interval_name: intervalName,
				maintenance_type: maintenanceType,
				notes: notes,
				performed_by: performedBy ? parseInt(performedBy) : null
			});

			return { success: true, message: 'Maintenance logged successfully' };
		} catch (err) {
			console.error('Error logging maintenance:', err);
			return fail(500, { error: 'Failed to log maintenance' });
		}
	}
};
