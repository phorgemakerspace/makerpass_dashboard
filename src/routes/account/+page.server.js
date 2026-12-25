import { onboardingStatus } from '$lib/server/onboarding.js';
import { passwordLogin, changePassword, passwordError, hasPassword } from '$lib/server/accounts.js';
import { memberTraining } from '$lib/server/training.js';
import { waiverHistory, completeWaiver } from '$lib/server/waivers.js';
import { completions } from '$lib/server/lms.js';
import { needsWaiver } from '$lib/access.js';
import { fail, redirect } from '@sveltejs/kit';
import { getDb, adminDb, permissionDb } from '$lib/database.js';
import { logActivity } from '$lib/server/members.js';
import { action, paidCheckout } from '$lib/server/community.js';
import { getStripeClient } from '$lib/server/stripe.js';
import { setConsent } from '$lib/server/notifications.js';
import { mailReady } from '$lib/server/mail.js';
import { portalSession, requestCode, verifyCode, signOut, setPortalCookie } from '$lib/server/portal.js';
import { attendeeTickets, EventProblem, voidTicket } from '$lib/server/events.js';
import { settleCheckout } from '$lib/server/checkout.js';
import { accessLabel, billingLabel } from '$lib/membership.js';

const normalize = data => String(data.get('email') || '').trim().toLowerCase();
const canRestart = member => Boolean(process.env.MEMBERSHIP_PRICE_ID && member?.customer_id &&
	['none','canceled','incomplete_expired'].includes(member.subscription_status));
function ownTicket(session, id) {
	const ticket = attendeeTickets(session.email, session.member?.id ?? null).find(t => t.id === id);
	if (!ticket) throw new EventProblem('Ticket unavailable.');
	return ticket;
}
function authenticated(fn) {
	return ({ cookies, request, url }) => action(async () => {
		const data = await request.formData();
		const session = portalSession(cookies);
		if (!session) throw new EventProblem('Sign in again to continue.');
		return fn(session, data, url);
	});
}

export async function load({ cookies, url }) {
	const session = portalSession(cookies);
	const event = Number(url.searchParams.get('event')) || null;
	if (!session) return { event, display:url.searchParams.get('display'), learn:url.searchParams.get('learn'), codeMode: url.searchParams.get('code') === '1', machine: url.searchParams.get('machine'), mail: mailReady() };
	const { member, email } = session;
	const onboarding = member && onboardingStatus(member.id);
	const stripe = getStripeClient();
	let tickets = attendeeTickets(email, member?.id ?? null);
	const checkout = url.searchParams.get('checkout');
	if (stripe && checkout && tickets.some(t => t.status === 'reserved' && t.checkout_id === checkout)) {
		try {
			await settleCheckout(await stripe.checkout.sessions.retrieve(checkout));
			tickets = attendeeTickets(email, member?.id ?? null);
		} catch { /* The signed webhook can still fulfill the order. */ }
	}
	return {
		email, onboarding, timezone: adminDb.getTimezone(),
		activeSessions:member && getDb().prepare(`SELECT r.name,r.resource_id,l.session_start FROM access_logs l
			JOIN resources r ON r.id=l.resource_id WHERE l.user_id=? AND l.access_method='qr'
			AND l.session_start IS NOT NULL AND l.session_end IS NULL ORDER BY l.id DESC`).all(member.id),
		waivers: member && waiverHistory(member.id),
		available: member && getDb().prepare("SELECT course FROM courses WHERE status='published'").all().map(c => c.course),
		training: member && completions(member.id), machineTraining: member && memberTraining(member.id),
		member: member && {
			hasPassword: hasPassword(member.id), name: member.name, address: member.address, billing: billingLabel(member), plan: member.subscription_type,
			access: accessLabel({ ...member, ...onboarding, qr_assigned: permissionDb.hasQrAccess(member.id), needs_waiver: needsWaiver(member.id) }), periodEnd: member.subscription_expires, ending: member.cancel_at_period_end,
			linked: !!(stripe && member.customer_id), restart: canRestart(member) && !!paidCheckout()
		},
		subscribed: !!getDb().prepare('SELECT 1 FROM subscriptions WHERE email=? AND enabled=1').get(email),
		tickets: tickets.filter(t => t.status !== 'void').map(({id, title, checked_in_at, code, price, starts_at, status, refunding}) =>
			({id, title, checked_in_at, code, price, starts_at, status: refunding ? "Refund pending" : status, upcoming: starts_at > new Date().toISOString()}))
	};
}

function finishLogin(cookies,url,token,data) {
	setPortalCookie(cookies,url,token);
	const display = String(data.get('display') || '');
	if (/^[a-z0-9_-]{1,64}$/i.test(display)) {
		const [key,code] = (cookies.get('display_scan') || '').split('.');
		cookies.delete('display_scan',{path:'/account'});
		redirect(303,'/use/'+display+(key === display && code ? '?code='+encodeURIComponent(code) : ''));
	}
	const machine = String(data.get('machine') || '');
	if (/^[a-z0-9_-]{1,64}$/i.test(machine)) redirect(303, '/job/' + machine);
	const learn = String(data.get('learn') || '');
	if (/^[a-z0-9_-]{1,80}$/.test(learn)) redirect(303,learn === 'catalog' ? '/learning' : '/learning/'+learn);
	const event = Number(data.get('event'));
	redirect(303, Number.isSafeInteger(event) && event > 0 ? '/community/' + event : '/account');
}

export const actions = {
	login: async ({ request,cookies,url,getClientAddress }) => {
		const data = await request.formData();
		const session = await passwordLogin(normalize(data),String(data.get('password') || ''),getClientAddress());
		if (!session) return fail(400,{ error: 'Unable to sign in. Check your details, try again later or use a one-time code.' });
		finishLogin(cookies,url,session,data);
	},
	password: async ({ request,cookies,url }) => {
		if (!portalSession(cookies)?.member) return fail(403,{error:'Sign in as a member first.'});
		const form = await request.formData();
		const problem = passwordError(form);
		if (problem) return fail(400,{ error: problem });
		const session = await changePassword(cookies.get('portal'),form.get('password'));
		if (!session) return fail(400,{ error:'Sign out and sign back in before setting your password.' });
		setPortalCookie(cookies,url,session);
		return { message: 'Password saved. Other sessions have been signed out.' };
	},
	request: async ({ request, getClientAddress }) => {
		const email = normalize(await request.formData());
		if (!mailReady()) return fail(503, { error: 'Email sign-in is unavailable. Contact the organizer.' });
		if (!/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(email) || email.length > 254) return fail(400, { error: 'Enter a valid email.' });
		try { await requestCode(email, getClientAddress()); }
		catch { return fail(503, { error: 'Could not send email. Try again in a minute.' }); }
		return { email, message: 'Check your email for a code. Codes expire in ten minutes.' };
	},
	verify: async ({ request, cookies, url }) => {
		const data = await request.formData();
		const email = normalize(data);
		const token = verifyCode(email, String(data.get('code')).trim());
		if (!token) return fail(400, { email, error: 'Incorrect or expired code.' });
		finishLogin(cookies,url,token,data);
	},
	logout: ({ cookies }) => {
		signOut(cookies);
		redirect(303, '/account');
	},
	sign: authenticated(({ member }, data) => {
		if (!member) throw new EventProblem('A member account is required.');
		completeWaiver(member.id, data);
		return { message: 'Waiver signed and saved.' };
	}),
	consent: authenticated(({ email }, data) => {
		setConsent(email, data.get('consent') === 'yes', 'verified account');
		return { message: 'Email preferences saved.' };
	}),
	profile: authenticated(({ member }, data) => {
		const name = String(data.get('name') || '').trim();
		const address = String(data.get('address') || '').trim();
		if (!member || !name || name.length > 120 || address.length > 500) throw new EventProblem('Check the name and address.');
		const db = getDb();
		db.transaction(() => {
			db.prepare('UPDATE users SET name=?, address=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(name, address, member.id);
			logActivity(member.id, 'Profile updated', 'Member self-service');
		})();
		return { message: 'Profile updated.' };
	}),
	cancel: authenticated((session, data) => {
		const ticket = ownTicket(session, Number(data.get('id')));
		if (ticket.starts_at <= new Date().toISOString()) throw new EventProblem('Registration has ended.');
		voidTicket(ticket.event_id, ticket.code);
		return { message: 'Registration canceled.' };
	}),
	resume: authenticated(async (session, data) => {
		const ticket = ownTicket(session, Number(data.get('id')));
		const stripe = getStripeClient();
		if (!stripe || ticket.status !== 'reserved' || !ticket.checkout_id) throw new EventProblem('Payment unavailable.');
		const checkout = await stripe.checkout.sessions.retrieve(ticket.checkout_id);
		if (checkout.status === 'open') return { location: checkout.url };
		await settleCheckout(checkout);
		return { message: 'Payment status refreshed.' };
	}),
	billing: authenticated(async ({ member, email }, data, url) => {
		const stripe = getStripeClient();
		const customer = member?.customer_id;
		if (!stripe || !customer || getDb().prepare('SELECT count(*) n FROM users WHERE customer_id=?').get(customer).n !== 1)
			throw new EventProblem('Contact staff to review your subscription link.');
		const record = await stripe.customers.retrieve(customer);
		if (record.deleted || record.email?.toLowerCase() !== email) throw new EventProblem('Contact staff to verify your billing email.');
		const back = url.origin + '/account';
		if (data.get('restart') === 'yes') {
			if (!canRestart(member) || !paidCheckout()) throw new EventProblem('Refresh to review your membership.');
			for await (const sub of stripe.subscriptions.list({ customer, status: 'all' })) {
				if (!['canceled','incomplete_expired'].includes(sub.status)) throw new EventProblem('An existing subscription needs review.');
			}
			const checkout = await stripe.checkout.sessions.create({
				mode: 'subscription', customer, success_url: back, cancel_url: back,
				line_items: [{ price: process.env.MEMBERSHIP_PRICE_ID, quantity: 1 }]
			}, { idempotencyKey: 'renew-' + member.id + '-' + (member.subscription_id || 'none') });
			return { location: checkout.url };
		}
		const portal = await stripe.billingPortal.sessions.create({ customer, return_url: back });
		return { location: portal.url };
	})
};
