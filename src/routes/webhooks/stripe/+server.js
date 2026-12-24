import { settleCheckout, recordRefund } from '$lib/server/checkout.js';
import { json } from '@sveltejs/kit';
import { settingsDb } from '$lib/database.js';
import { getStripeClient, refreshCustomer, stripeId } from '$lib/server/stripe.js';

export async function POST({ request }) {
	const stripe = getStripeClient();
	const secret = settingsDb.get('stripe_webhook_secret');
	if (!stripe || !secret) return json({ error: 'Stripe unavailable' }, { status: 503 });

	let event;
	try {
		event = stripe.webhooks.constructEvent(await request.text(), request.headers.get('stripe-signature'), secret);
	} catch {
		return json({ error: 'Invalid webhook signature' }, { status: 400 });
	}

	const subscriptionCheckout = event.type === 'checkout.session.completed' && event.data.object.mode === 'subscription';
	if (!subscriptionCheckout && (event.type === 'checkout.session.completed' || event.type === 'checkout.session.expired')) {
		await settleCheckout(event.data.object);
	}
	if (event.type === 'charge.refunded') recordRefund(event.data.object);

	// Re-read current subscriptions instead of applying a possibly stale event.
	// Duplicate deliveries are no-ops when the membership hasn't changed.
	if (subscriptionCheckout || event.type.startsWith('customer.subscription.') ||
		['customer.deleted', 'invoice.paid', 'invoice.payment_succeeded', 'invoice.payment_failed'].includes(event.type)) {
		const object = event.data.object;
		const customerId = event.type === 'customer.deleted' ? object.id : stripeId(object.customer);
		if (customerId) {
			try {
				const welcome = subscriptionCheckout || ['customer.subscription.created','customer.subscription.updated',
					'invoice.paid','invoice.payment_succeeded'].includes(event.type);
				await refreshCustomer(stripe, customerId, null, welcome);
			} catch {
				return json({ error: 'Unable to refresh membership' }, { status: 503 });
			}
		}
	}
	return json({ received: true });
}
