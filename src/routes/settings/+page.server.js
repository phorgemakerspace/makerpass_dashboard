import { saveBranding, defaultColors } from '$lib/server/branding.js';
import { fail } from '@sveltejs/kit';
import { adminDb, settingsDb, getDb } from '$lib/database.js';
import { getStripeClient, syncMembers } from '$lib/server/stripe.js';

export async function load() {
	const admin = adminDb.getAdmin();
	const retentionSettings = adminDb.getRetentionSettings();
	const maintenanceThreshold = adminDb.getMaintenanceThreshold();
	const timezone = adminDb.getTimezone();
	const dataStats = adminDb.getDataStatistics();
	
	// Get Stripe settings
	const stripeSettings = {
		stripe_enabled: settingsDb.get('stripe_enabled') === 'true',
		has_stripe_webhook_secret: !!settingsDb.get('stripe_webhook_secret'),
		stripe_public_key: settingsDb.get('stripe_public_key') || '',
		has_stripe_secret_key: !!settingsDb.get('stripe_secret_key')
	};
	
	return {
		apiKey: admin.api_key,
		adminId: admin.id,
		accessLogRetentionDays: retentionSettings.accessLogRetentionDays,
		maintenanceLogRetentionDays: retentionSettings.maintenanceLogRetentionDays,
		maintenanceThreshold: maintenanceThreshold,
		timezone: timezone,
		dataStatistics: dataStats,
		...stripeSettings
	};
}

export const actions = {
	saveTheme: async ({ request }) => {
		const error = await saveBranding(await request.formData());
		if (error) return fail(400, { error });
		return { success: true, message: 'Theme saved.' };
	},

	resetColors: () => {
		adminDb.updateThemeColors(adminDb.getAdmin().id, defaultColors);
		return { success: true, message: 'Theme colors reset. Your member logo is unchanged.' };
	},

	regenerateApiKey: async ({ request }) => {
		const data = await request.formData();
		const adminId = data.get('admin_id');

		if (!adminId) {
			return fail(400, { error: 'Admin ID is required' });
		}

		try {
			adminDb.regenerateApiKey(adminId);
			return { success: true, message: 'API key regenerated successfully' };
		} catch (error) {
			console.error('Regenerate API key error:', error);
			return fail(500, { error: 'Failed to regenerate API key' });
		}
	},

	updateRetentionSettings: async ({ request }) => {
		const data = await request.formData();
		const accessLogDays = parseInt(data.get('access_log_retention_days'));
		const maintenanceLogDays = parseInt(data.get('maintenance_log_retention_days'));
		const adminId = data.get('admin_id');

		if (!adminId || isNaN(accessLogDays) || isNaN(maintenanceLogDays)) {
			return fail(400, { error: 'Valid retention days and admin ID are required' });
		}

		if (accessLogDays < 1 || accessLogDays > 3650 || maintenanceLogDays < 1 || maintenanceLogDays > 3650) {
			return fail(400, { error: 'Retention days must be between 1 and 3650 (10 years)' });
		}

		try {
			adminDb.updateRetentionSettings(adminId, accessLogDays, maintenanceLogDays);
			return { success: true, message: 'Data retention settings updated successfully' };
		} catch (error) {
			console.error('Update retention settings error:', error);
			return fail(500, { error: 'Failed to update retention settings' });
		}
	},

	updateMaintenanceThreshold: async ({ request }) => {
		const data = await request.formData();
		const threshold = parseInt(data.get('maintenance_threshold'));
		const adminId = data.get('admin_id');

		if (!adminId || isNaN(threshold)) {
			return fail(400, { error: 'Valid maintenance threshold and admin ID are required' });
		}

		if (threshold < 1 || threshold > 100) {
			return fail(400, { error: 'Maintenance threshold must be between 1 and 100 percent' });
		}

		try {
			adminDb.updateMaintenanceThreshold(adminId, threshold);
			return { success: true, message: 'Maintenance threshold updated successfully' };
		} catch (error) {
			console.error('Update maintenance threshold error:', error);
			return fail(500, { error: 'Failed to update maintenance threshold' });
		}
	},

	cleanupOldData: async ({ request }) => {
		const data = await request.formData();
		const adminId = data.get('admin_id');

		if (!adminId) {
			return fail(400, { error: 'Admin ID is required' });
		}

		try {
			const result = adminDb.cleanupAllOldData();
			return { 
				success: true, 
				message: `Cleanup completed: ${result.accessLogsDeleted} access logs and ${result.maintenanceEventsDeleted} maintenance events deleted`,
				cleanupResult: result
			};
		} catch (error) {
			console.error('Cleanup error:', error);
			return fail(500, { error: 'Failed to cleanup old data' });
		}
	},

	updateStripeSettings: async ({ request }) => {
		const data = await request.formData();
		const adminId = data.get('admin_id');

		if (!adminId) {
			return fail(400, { error: 'Admin ID is required' });
		}

		try {
			const stripeEnabled = data.get('stripe_enabled') === 'on';
			const webhookSecret = data.get('stripe_webhook_secret')?.trim();
			const publicKey = data.get('stripe_public_key') || '';
			const secretKey = data.get('stripe_secret_key')?.trim();

			getDb().transaction(() => {
				settingsDb.set('stripe_enabled', stripeEnabled.toString());
				if (webhookSecret) settingsDb.set('stripe_webhook_secret', webhookSecret);
				settingsDb.set('stripe_public_key', publicKey);
				if (secretKey) settingsDb.set('stripe_secret_key', secretKey);
			})();

			return { success: true, message: 'Stripe settings updated successfully' };
		} catch (error) {
			console.error('Update Stripe settings error:', error);
			return fail(500, { error: 'Failed to update Stripe settings' });
		}
	},

	updateTimezone: async ({ request }) => {
		const data = await request.formData();
		const timezone = data.get('timezone');
		const adminId = data.get('admin_id');

		if (!timezone || !adminId) {
			return fail(400, { error: 'Timezone and admin ID are required' });
		}

		try {
			adminDb.updateTimezone(adminId, timezone);
			return { success: true, message: 'Timezone updated successfully' };
		} catch (error) {
			console.error('Update timezone error:', error);
			return fail(500, { error: 'Failed to update timezone' });
		}
	},

	syncStripeUsers: async () => {
		const stripe = getStripeClient();
		if (!stripe) return fail(400, { error: 'Enable Stripe and save a secret key first.' });
		try {
			const stats = await syncMembers(stripe);
			return { success: true, message: 'Membership sync complete.', stats };
		} catch {
			return fail(502, { error: 'Could not complete sync. Check the Stripe key and retry.' });
		}
	}
};
