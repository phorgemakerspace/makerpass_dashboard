import { notificationCount, setConsent } from '$lib/server/notifications.js';
import { approveMember } from '$lib/server/onboarding.js';
import { action } from '$lib/server/community.js';
import { fail, redirect } from '@sveltejs/kit';
import { getDb, resourceDb, adminDb } from '$lib/database.js';
import { saveMember, logActivity } from '$lib/server/members.js';

export function load() {
	return {
		timezone: adminDb.getTimezone(),
		notificationCount: notificationCount(),
		users: getDb().prepare(`
			SELECT EXISTS(SELECT 1 FROM pending_waivers p WHERE p.member_id=u.id AND p.required=1) AS needs_waiver,
				EXISTS(SELECT 1 FROM pending_waivers p WHERE p.member_id=u.id) AS unsigned,
				EXISTS(SELECT 1 FROM user_resources p JOIN resources r ON r.id=p.resource_id WHERE p.user_id=u.id AND r.qr_access=1) qr_assigned,
				o.approval_pending, o.has_password, o.has_waiver_policy, o.assigned, o.trained,
				EXISTS(SELECT 1 FROM subscriptions s WHERE s.email=u.email AND s.enabled=1) notifications,
				u.id, u.name, u.email, u.created_at, u.enabled, u.archived_at, u.customer_id,
				u.subscription_type, u.subscription_status, u.subscription_expires,
				(u.subscription_status IN ('active','trialing') AND u.cancel_at_period_end=0 AND
					datetime(u.subscription_expires) BETWEEN datetime('now') AND datetime('now','+30 days')) AS renewing, u.cancel_at_period_end, COUNT(ur.id) AS permissions
			FROM users u LEFT JOIN onboarding_status o ON o.member_id=u.id LEFT JOIN user_resources ur ON ur.user_id = u.id
			GROUP BY u.id ORDER BY u.name COLLATE NOCASE
		`).all(),
		resources: resourceDb.getAll()
	};
}

export const actions = {
	consent: ({request}) => action(async () => {
		const form = await request.formData();
		const choice = form.get('choice');
		if (!['add','remove'].includes(choice)) return fail(400,{error:'Choose opt in or opt out.'});
		if (choice === 'add' && !form.has('confirmed'))
			return fail(400,{error:'Confirm the request before opting someone in.'});
		setConsent(String(form.get('email') || ''),choice === 'add','staff recorded request');
		return {message: choice === 'add' ? 'Opt-in recorded.' : 'Opt-out recorded. Refresh any lists you already copied.'};
	}),
	approve: ({request}) => action(async () => approveMember(Number((await request.formData()).get('id')))),
	create: async ({ request }) => {
		const result = saveMember(await request.formData());
		if (result.success) redirect(303, '/users/' + result.id);
		return result;
	},
	update: async ({ request }) => {
		const data = await request.formData();
		return saveMember(data, Number(data.get('id')));
	},
	toggleStatus: async ({ request }) => {
		const data = await request.formData();
		const id = Number(data.get('id'));
		const enabled = data.get('enabled') === 'true';
		const db = getDb();
		return db.transaction(() => {
			const result = db.prepare('UPDATE users SET enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND archived_at IS NULL')
				.run(Number(enabled), id);
			if (!result.changes) return fail(404, { error: 'Member unavailable.' });
			logActivity(id, enabled ? 'Local hold removed' : 'Local access on hold', 'Stripe billing unchanged');
			return { success: true };
		})();
	}
};
