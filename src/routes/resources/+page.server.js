import { qrAccess } from '$lib/server/qr-access.js';
import { fail } from '@sveltejs/kit';
import { resourceDb, adminDb, logDb, getDb } from '$lib/database.js';

export async function load() {
	const resources = resourceDb.getAll();
	
	// Enhance resources with session/access data
	const enhancedResources = resources.map(resource => {
		if (resource.qr_access) resource.connection_status = qrAccess.online(resource.resource_id) ? 'online' : 'offline';
		if (resource.type === 'machine') {
			const requiredCourses = getDb().prepare('SELECT COUNT(*) n FROM machine_requirements WHERE resource_id=?').get(resource.id).n;
			// For machines, get active session data
			const activeSession = logDb.getActiveSession(resource.id);
			return {
				...resource,
				activeSession, requiredCourses,
				isActive: !!activeSession,
				activeUser: activeSession?.user_name || null
			};
		} else {
			// For doors, get most recent access
			const recentAccess = logDb.getRecentAccess(resource.id);
			return {
				...resource,
				recentAccess,
				lastUser: recentAccess?.user_name || null,
				lastAccess: recentAccess?.timestamp || null
			};
		}
	});
	
	// Group resources by type
	const doors = enhancedResources.filter(r => r.type === 'door');
	const machines = enhancedResources.filter(r => r.type === 'machine');
	
	// Group machines by category
	const machinesByCategory = {};
	machines.forEach(machine => {
		const category = machine.category || 'Other';
		if (!machinesByCategory[category]) {
			machinesByCategory[category] = [];
		}
		machinesByCategory[category].push(machine);
	});
	
	return {
		timezone: adminDb.getTimezone(),
		resources: enhancedResources,
		groupedResources: {
			doors,
			machines: machinesByCategory
		}
	};
}

export const actions = {
	create: async ({ request }) => {
		const data = await request.formData();
		const name = data.get('name');
		const type = data.get('type');
		const category = data.get('category') || null;
		const mode = data.get('mode') || (data.get('manual_usage') === 'on' ? 'manual' : 'qr');
		if (!['qr','manual'].includes(mode) || (mode === 'manual' && type !== 'machine'))
			return fail(400,{ error:'Choose a valid access method.' });
		const manual = mode === 'manual';

		if (!name || !type) {
			return fail(400, { error: 'Name and type are required' });
		}

		if (!['door', 'machine'].includes(type)) {
			return fail(400, { error: 'Type must be door or machine' });
		}

		if (type === 'machine' && !category) {
			return fail(400, { error: 'Category is required for machines' });
		}

		try {
			resourceDb.create({
				name,
				type,
				category,
				manual_usage: manual, qr_access: mode === 'qr',
			});
			
			return { success: true, message: 'Resource created successfully' };
		} catch (error) {
			console.error('Create resource error:', error);
			return fail(500, { error: 'Failed to create resource' });
		}
	},

	delete: async ({ request }) => {
		const data = await request.formData();
		const id = data.get('id');

		if (!id) {
			return fail(400, { error: 'Resource ID is required' });
		}

		try {
			const current = resourceDb.getById(id);
			if (getDb().prepare('SELECT 1 FROM onboarding_policy WHERE door_id=?').get(id))
				return fail(409,{error:'Change the front door in Settings before deleting this door.'});
			if (current && (qrAccess.busy(current.resource_id) || logDb.getActiveSession(id)))
				return fail(409,{ error:'End the session before deleting this resource.' });
			resourceDb.delete(id);
			if (current) qrAccess.disconnect(current.resource_id);
			return { success: true, message: 'Resource deleted successfully' };
		} catch (error) {
			console.error('Delete resource error:', error);
			return fail(500, { error: 'Failed to delete resource' });
		}
	},

	update: async ({ request }) => {
		const data = await request.formData();
		const id = data.get('id');
		const name = data.get('name');
		const type = data.get('type');
		const category = data.get('category') || null;
		const mode = data.get('mode') || (data.get('manual_usage') === 'on' ? 'manual' : 'qr');
		if (!['qr','manual'].includes(mode) || (mode === 'manual' && type !== 'machine'))
			return fail(400,{ error:'Choose a valid access method.' });
		const manual = mode === 'manual';

		if (!id || !name || !type) {
			return fail(400, { error: 'ID, name and type are required' });
		}

		if (!['door', 'machine'].includes(type)) {
			return fail(400, { error: 'Type must be door or machine' });
		}

		if (type === 'machine' && !category) {
			return fail(400, { error: 'Category is required for machines' });
		}

		try {
			// Get current resource to preserve enabled status
			const currentResource = resourceDb.getById(id);
			if (!currentResource) {
				return fail(404, { error: 'Resource not found' });
			}

			if (type !== 'door' && getDb().prepare('SELECT 1 FROM onboarding_policy WHERE door_id=? UNION ALL SELECT 1 FROM member_onboarding WHERE door_id=?').get(id,id))
				return fail(409,{error:'This door is used for member onboarding and cannot become a machine.'});
			const changed = type !== currentResource.type || manual !== !!currentResource.manual_usage ||
				(mode === 'qr') !== !!currentResource.qr_access;
			if (qrAccess.busy(currentResource.resource_id) || (changed && logDb.getActiveSession(id))) return fail(409, { error: 'End the active session before changing tracking.' });
			if (type !== 'machine' && getDb().prepare('SELECT 1 FROM machine_requirements WHERE resource_id=?').get(id))
				return fail(409, { error: 'Remove training requirements in machine Details before changing to a door.' });
			resourceDb.update(id, {
				name,
				type,
				category,
				manual_usage: manual, qr_access: mode === 'qr',
				enabled: currentResource.enabled // Preserve current enabled status
			});
			
			if (changed) {
				qrAccess.disconnect(currentResource.resource_id);
				resourceDb.updateConnectionStatus(currentResource.resource_id,'offline');
			}
			return { success: true, message: 'Resource updated successfully' };
		} catch (error) {
			console.error('Update resource error:', error);
			return fail(500, { error: 'Failed to update resource' });
		}
	},

	toggleStatus: async ({ request }) => {
		const data = await request.formData();
		const id = data.get('id');
		const enabled = data.get('enabled') === 'true';

		if (!id) {
			return fail(400, { error: 'Resource ID is required' });
		}

		try {
			const current = resourceDb.getById(id);
			resourceDb.updateStatus(id, enabled);
			if (current?.qr_access) qrAccess.refresh(current.resource_id);
			return { success: true, message: `Resource ${enabled ? 'enabled' : 'disabled'} successfully` };
		} catch (error) {
			console.error('Toggle status error:', error);
			return fail(500, { error: 'Failed to update resource status' });
		}
	}
};
