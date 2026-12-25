import { onboardingPolicy, savePolicy } from '$lib/server/onboarding.js';
import { action } from '$lib/server/community.js';
import { EventProblem } from '$lib/server/events.js';
import { published, publish } from '$lib/server/waivers.js';
import { template, saveWelcome, preview } from '$lib/server/welcome.js';
import { gmailSettings, startGmail, finishGmail, disconnectGmail, setGmailSender } from '$lib/server/gmail.js';
import { deliver, mailReady } from '$lib/server/mail.js';

import { saveBranding, defaultColors } from '$lib/server/branding.js';
import { fail, redirect } from '@sveltejs/kit';
import { adminDb, settingsDb, getDb } from '$lib/database.js';
import { getStripeClient, syncMembers } from '$lib/server/stripe.js';

export async function load({ url }) {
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
		gmail: gmailSettings(),
		policy: onboardingPolicy(),
		doors: getDb().prepare("SELECT id,name,enabled FROM resources WHERE type='door' AND qr_access=1 ORDER BY name").all(),
		courses: getDb().prepare("SELECT course,title FROM courses WHERE status='published' ORDER BY title").all(),
		waivers: published(), template: template(), mail: mailReady(),
		sample: preview({ name: 'Alex' },url.origin),
		pending: getDb().prepare(`SELECT waiver_id, COUNT(*) n FROM pending_waivers p JOIN users u ON u.id=p.member_id
			WHERE u.archived_at IS NULL GROUP BY waiver_id`).all(),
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
	connectGmail: async ({ request, cookies }) => {
		const url = startGmail(await request.formData(), cookies.get('session'));
		if (!url) return fail(400, { error: 'Check the web client ID, secret and HTTPS site address.' });
		redirect(303, url, { external: ['https://accounts.google.com'] });
	},
	finishGmail: async ({ request, cookies }) => {
		try {
			if (await finishGmail(await request.formData(), cookies.get('session'))) {
				return { message: 'Gmail connected. Send a test to your mailbox to check delivery.' };
			}
			return fail(400, { error: 'Gmail connection canceled or expired. Start again and allow sending.' });
		} catch {
			return fail(502, { error: 'Could not connect Gmail. Check your Google web client, consent settings and server storage.' });
		}
	},
	gmailSender: ({ request }) => action(async () => {
		const data = await request.formData();
		if (!setGmailSender(data.get('mailbox'), data.get('address'), data.get('name')))
			throw new EventProblem('Check the sender name, email address and connected mailbox.');
		return { message: 'Sender saved. Send a test and check the From address in Gmail.' };
	}),
	testGmail: async () => {
		const email = gmailSettings().mailbox;
		if (!email) return fail(400, { error: 'Connect Gmail first.' });
		try {
			await deliver(email, 'MakerPass delivery test', 'MakerPass can send email from this mailbox. This test contains no member data.');
			return { message: 'Gmail accepted the test. Check the inbox and spam folder for ' + email + '.' };
		} catch {
			return fail(502, { error: 'Test failed. Check that the Gmail API is enabled and reconnect the mailbox.' });
		}
	},
	disconnectGmail: () => {
		disconnectGmail();
		return { message: 'Gmail credentials removed from MakerPass.' };
	},
	onboarding: ({request}) => action(async () => savePolicy(await request.formData())),
	publish: ({ request }) => action(async () => {
		publish(await request.formData());
		return { message: 'Waiver published. Members can sign it from My account.' };
	}),
	policy: ({ request }) => action(async () => {
		const data = await request.formData();
		const policy = data.get('policy');
		if (!['required','optional','retire'].includes(policy)) throw new EventProblem('Select a policy.');
		const result = getDb().prepare(`UPDATE waivers SET required=?,retired_at=CASE WHEN ? THEN CURRENT_TIMESTAMP END
			WHERE id=? AND retired_at IS NULL`).run(Number(policy==='required'),Number(policy==='retire'),Number(data.get('id')));
		if (!result.changes) throw new EventProblem('Waiver unavailable.');
		return { message: 'Waiver policy updated.' };
	}),
	welcome: ({ request }) => action(async () => {
		saveWelcome(await request.formData());
		return { message: 'Welcome template saved.' };
	}),
	saveTheme: async ({ request }) => {
		const error = await saveBranding(await request.formData());
		if (error) return fail(400, { error });
		return { success: true, message: 'Theme saved.' };
	},

	resetColors: () => {
		adminDb.updateThemeColors(adminDb.getAdmin().id, defaultColors);
		return { success: true, message: 'Theme colors reset. Your member logo is unchanged.' };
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

	syncStripeUsers: async ({ request }) => {
		const data = await request.formData();
		const preview = data.get('mode') !== 'apply';
		const activeOnly = data.get('scope') !== 'all';
		const stripe = getStripeClient();
		if (!stripe) return fail(400, { error: 'Enable Stripe and save a secret key first.' });
		try {
			const stats = await syncMembers(stripe, { preview, activeOnly });
			return { success: true, message: preview ? 'Preview only. No members have changed.' : 'Membership sync complete.', stats };
		} catch {
			return fail(502, { error: 'Could not complete sync. Check the Stripe key and retry.' });
		}
	}
};
