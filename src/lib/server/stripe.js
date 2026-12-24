import { queueWelcome } from './welcome.js';
import Stripe from 'stripe';
import { getDb, settingsDb, unassignedCard, userDb } from '../database.js';
import { logActivity } from './members.js';

export function getStripeClient() {
	const key = settingsDb.get('stripe_secret_key');
	if (!key || settingsDb.get('stripe_enabled') !== 'true') return null;
	return new Stripe(key, { apiVersion: '2024-06-20', timeout: 10000, maxNetworkRetries: 1 });
}

export const stripeId = object => typeof object === 'string' ? object : object?.id;

// The most recent canceled subscription must never override an active plan.
const priority = ['active', 'trialing', 'past_due', 'unpaid', 'paused', 'incomplete', 'canceled', 'incomplete_expired'];

function preferred(current, candidate) {
	if (!current) return candidate;
	const rank = status => priority.includes(status) ? priority.indexOf(status) : priority.length;
	const difference = rank(candidate.status) - rank(current.status);
	if (difference === 0) return candidate.created > current.created ? candidate : current;
	return difference < 0 ? candidate : current;
}

async function planName(stripe, subscription, products) {
	const price = subscription?.items.data[0]?.price;
	if (!price) return null;
	if (price.nickname) return price.nickname;
	if (price.product?.name) return price.product.name;
	if (typeof price.product === 'string' && !products.has(price.product)) {
		try {
			products.set(price.product, (await stripe.products.retrieve(price.product)).name);
		} catch {
			products.set(price.product, null);
		}
	}
	return products.get(price.product) || price.lookup_key || price.id;
}

// Only seed profile fields on import. Matching email addresses require an
// explicit link, as they don't prove two records belong to the same person.
export function applySubscription(customer, subscription, plan, linkId = null, welcome = false) {
	const db = getDb();
	return db.transaction(() => {
		const matches = db.prepare('SELECT * FROM users WHERE customer_id = ?').all(customer.id);
		if (matches.length > 1 || (linkId && matches.length)) return 'conflicts';
		let member = matches[0];
		const email = customer.email?.trim();
		let created = false;
		if (linkId) {
			member = userDb.getById(linkId);
			if (!member || member.customer_id || !email || member.email.toLowerCase() !== email.toLowerCase()) return 'conflicts';
		}
		if (!member) {
			if (!email || !subscription || customer.deleted) return 'skipped';
			if (db.prepare('SELECT 1 FROM users WHERE email = ? COLLATE NOCASE').get(email)) return 'conflicts';
			const a = customer.address;
			const address = a && [a.line1, a.line2, a.city, a.state, a.postal_code, a.country].filter(Boolean).join(', ');
			const result = db.prepare('INSERT INTO users (name, email, rfid, address) VALUES (?, ?, ?, ?)')
				.run(customer.name?.trim() || email.split('@')[0], email, unassignedCard(), address || null);
			member = userDb.getById(result.lastInsertRowid);
			created = true;
		}

		const status = subscription?.status || 'none';
		const firstActivation = (member.subscription_status === 'incomplete' && member.subscription_id === subscription?.id)
			|| (member.subscription_status === 'none' && !member.subscription_id);
		if (welcome && (created || firstActivation) && !member.archived_at && ['active','trialing'].includes(status))
			queueWelcome(member.id, process.env.ORIGIN, 'stripe');
		const ends = subscription?.current_period_end ? new Date(subscription.current_period_end * 1000).toISOString() : null;
		const cancel = Number(!!subscription?.cancel_at_period_end);
		const subscriptionId = subscription?.id || null;
		if (member.customer_id === customer.id && member.subscription_status === status &&
			member.subscription_id === subscriptionId && member.subscription_type === plan &&
			member.subscription_expires === ends && member.cancel_at_period_end === cancel) return 'unchanged';

		db.prepare(`UPDATE users SET customer_id = ?, subscription_id = ?, subscription_status = ?,
			subscription_type = ?, subscription_expires = ?, cancel_at_period_end = ?, updated_at = CURRENT_TIMESTAMP
			WHERE id = ?`).run(customer.id, subscriptionId, status, plan, ends, cancel, member.id);
		logActivity(member.id, created ? 'Imported from Stripe' : linkId ? 'Stripe linked' : 'Subscription updated',
			[plan, status, cancel ? 'Ends at period close' : null, subscriptionId].filter(Boolean).join(' · '));
		return created ? 'created' : 'updated';
	}).immediate();
}

export async function refreshCustomer(stripe, customerId, linkId = null, welcome = false) {
	const customer = await stripe.customers.retrieve(customerId);
	if (customer.deleted && linkId) return 'conflicts';
	let best;
	if (!customer.deleted) {
		for await (const sub of stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 100 })) {
			best = preferred(best, sub);
		}
	}
	return applySubscription(customer, best, await planName(stripe, best, new Map()), linkId, welcome);
}

export async function syncMembers(stripe) {
	const customers = new Map();
	const products = new Map();
	const stats = { processed: 0, created: 0, updated: 0, unchanged: 0, conflicts: 0, skipped: 0, review: [] };
	for await (const sub of stripe.subscriptions.list({ status: 'all', limit: 100, expand: ['data.customer'] })) {
		const id = stripeId(sub.customer);
		customers.set(id, preferred(customers.get(id), sub));
		stats.processed++;
	}
	for (const [id, sub] of customers) {
		const customer = typeof sub.customer === 'string' ? await stripe.customers.retrieve(id) : sub.customer;
		const current = customer.deleted ? null : sub;
		const plan = await planName(stripe, current, products);
		const outcome = applySubscription(customer, current, plan);
		stats[outcome]++;
		if (outcome === 'conflicts') stats.review.push({ id, email: customer.email || 'Email unavailable' });
	}
	return stats;
}
