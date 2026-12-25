import { onboardingStatus, approveMember } from '$lib/server/onboarding.js';
import { memberTraining, updateTraining } from '$lib/server/training.js';
import { action } from '$lib/server/community.js';
import { attachment, completeWaiver, voidWaiver, waiverHistory, today } from '$lib/server/waivers.js';
import { hasPassword } from '$lib/server/accounts.js';
import { preview, queueWelcome, welcomeStatus, welcomeWithSetup } from '$lib/server/welcome.js';
import { mailReady } from '$lib/server/mail.js';
import { needsWaiver } from '$lib/access.js';
import { completions } from '$lib/server/lms.js';
import { requestCode } from '$lib/server/portal.js';
import { attendeeTickets } from '$lib/server/events.js';
import { error, fail } from '@sveltejs/kit';
import { adminDb, getDb, settingsDb, logDb, permissionDb, userDb } from '$lib/database.js';
import { getStripeClient } from '$lib/server/stripe.js';
import { billingAction, billingView } from '$lib/server/billing.js';
import { logActivity, saveMember } from '$lib/server/members.js';

export async function load({ params, url }) {
	const db = getDb();
	const member = userDb.getById(Number(params.id));
	if (!member) error(404, 'Member not found');
	const stripe = getStripeClient();
	return {
		training: completions(member.id), machineTraining: memberTraining(member.id,true),
		waivers: waiverHistory(member.id,true), today: today(),
		hasPassword: hasPassword(member.id), welcome: preview(member,url.origin), delivery: welcomeStatus(member.id), mail: mailReady(),
		user: { ...member, ...onboardingStatus(member.id), qr_assigned: permissionDb.hasQrAccess(member.id), needs_waiver: needsWaiver(member.id), permissions: permissionDb.getUserPermissions(member.id) },
		allResources: db.prepare('SELECT id, name, type FROM resources ORDER BY name').all(),
		recentActivity: logDb.getAll({ userId: member.id, limit: 10 }),
		registrations: attendeeTickets(null, member.id),
		history: db.prepare('SELECT * FROM member_activity WHERE user_id = ? ORDER BY id DESC LIMIT 25').all(member.id),
		timezone: adminDb.getTimezone(),
		stripeEnabled: !!stripe,
		live: !settingsDb.get('stripe_secret_key')?.includes('_test_'),
		billing: await billingView(stripe, member)
	};
}

export const actions = {
	approve: ({params}) => action(() => approveMember(Number(params.id))),
	training: ({ params, request }) => action(async () =>
		updateTraining({ memberId: Number(params.id) }, await request.formData())),
	external: ({ params, request }) => action(async () => {
		if (Number(request.headers.get('content-length')) > 6 * 1024 * 1024)
			return fail(413, { error: 'Choose a signed copy up to 5 MB.' });
		const form = await request.formData();
		completeWaiver(Number(params.id),form,true,await attachment(form.get('file')));
		return { message: 'External waiver recorded.' };
	}),
	voidWaiver: ({ params, request }) => action(async () => {
		voidWaiver(Number(params.id), Number((await request.formData()).get('record')));
		return { message: 'Waiver completion voided.' };
	}),
	welcome: ({ params, request, url }) => action(async () => {
		const data = await request.formData();
		queueWelcome(Number(params.id),url.origin,data.get('mode'),data.get('key'));
		return { message: data.get('mode') === 'manual' ? 'Manual delivery recorded.' : 'Welcome email queued.' };
	}),
	setupLink: ({ params, url }) => {
		const member = userDb.getById(Number(params.id));
		if (!member || member.archived_at || hasPassword(member.id))
			return fail(409, { error: 'Member unavailable or already activated.' });
		const message = preview(member,url.origin);
		const setup = welcomeWithSetup(member.id,message.body,url.origin);
		logActivity(member.id, 'Account setup link generated', 'Expires in 24 hours');
		return { setup: { ...setup, memberId:member.id, email:member.email, subject:message.subject } };
	},
	invite: async ({ params, url }) => {
		const member = userDb.getById(Number(params.id));
		if (!member || member.archived_at) return fail(400, { error: 'Member unavailable.' });
		let invite;
		await requestCode(member.email.trim().toLowerCase(), 'staff-' + member.id, async (email, subject, message) => {
			invite = { email, message: url.origin + '/account?code=1 — ' + message };
		});
		if (!invite) return fail(429, { error: 'Wait a minute before generating a new code.' });
		logActivity(member.id, 'Staff generated a sign-in code', 'Expires in ten minutes');
		return { invite };
	},
	updateUser: async ({ request, params }) => saveMember(await request.formData(), Number(params.id)),
	billing: async ({ request, params }) => billingAction(getStripeClient(), Number(params.id), await request.formData()),
	archive: async ({ params, request }) => {
		const archive = (await request.formData()).get('archive') === 'yes';
		const id = Number(params.id);
		const db = getDb();
		return db.transaction(() => {
			const member = userDb.getById(id);
			if (!member) return fail(404, { error: 'Member not found.' });
			if (archive && logDb.getAllActiveSessions().some(session => session.user_id === id)) {
				return fail(409, { error: 'End active machine sessions before archiving.' });
			}
			db.prepare('UPDATE users SET archived_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
				.run(archive ? new Date().toISOString() : null, id);
			const message = archive ? 'Member archived.' : 'Member restored.';
			logActivity(id, message, 'Stripe billing unchanged');
			return { success: true, message };
		}).immediate();
	}
};
