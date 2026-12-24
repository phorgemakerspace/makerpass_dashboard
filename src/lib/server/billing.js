import { randomUUID } from 'node:crypto';
import { fail } from '@sveltejs/kit';
import { getDb, userDb } from '../database.js';
import { refreshCustomer, stripeId } from './stripe.js';
import { logActivity } from './members.js';

// Stripe sends integer amounts in its currency's minor unit.
export function money(amount, currency) {
	const code = currency.toUpperCase();
	const zeroDecimal = 'BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF UGX VND VUV XAF XOF XPF'.split(' ');
	const digits = ['BHD', 'JOD', 'KWD', 'OMR', 'TND'].includes(code) ? 3 : zeroDecimal.includes(code) ? 0 : 2;
	// Stripe represents UGX and ISK with two decimal places for compatibility.
	const divisor = code === 'UGX' ? 100 : 10 ** digits;
	return (amount / divisor).toFixed(digits) + ' ' + code;
}

function invoiceSummary(invoice, customer) {
	if (!invoice.subscription || stripeId(invoice.customer) !== customer) return null;
	const charge = invoice.charge;
	const payable = invoice.status === 'open' && invoice.amount_remaining > 0;
	const refundable = invoice.status === 'paid' && charge?.paid && charge.captured && !charge.disputed &&
		stripeId(charge.customer) === customer && stripeId(charge.invoice) === invoice.id &&
		charge.currency === invoice.currency && charge.amount_captured > charge.amount_refunded;
	const amount = payable ? invoice.amount_remaining : refundable ? charge.amount_captured - charge.amount_refunded : 0;
	return {
		id: invoice.id, number: invoice.number || invoice.id,
		date: new Date(invoice.created * 1000).toISOString(),
		status: charge?.refunded ? 'refunded' : charge?.amount_refunded ? 'partly refunded' : invoice.status,
		total: money(invoice.total, invoice.currency),
		operation: payable ? 'pay' : refundable ? 'refund' : null,
		amount, currency: invoice.currency, displayAmount: money(amount, invoice.currency),
		charge: refundable ? charge.id : ''
	};
}

function uniqueCustomer(member) {
	return member.customer_id && getDb().prepare('SELECT count(*) AS n FROM users WHERE customer_id = ?')
		.get(member.customer_id).n === 1;
}

export async function billingView(stripe, member) {
	if (!stripe || !member.customer_id) return null;
	if (!uniqueCustomer(member)) return { error: 'Multiple members share this Stripe customer. Resolve the link before billing.' };
	try {
		const page = await stripe.invoices.list({ customer: member.customer_id, limit: 20, expand: ['data.charge'] });
		return {
			requestId: randomUUID(),
			invoices: page.data.map(invoice => invoiceSummary(invoice, member.customer_id)).filter(Boolean)
		};
	} catch {
		return { error: 'Could not retrieve invoices. Check Stripe settings and refresh.' };
	}
}

const stale = () => fail(409, { error: 'Billing details changed or do not match. Refresh and review before trying again.' });

export async function billingAction(stripe, id, data) {
	const member = userDb.getById(id);
	if (!member || !stripe) return fail(400, { error: 'Member or Stripe connection unavailable.' });
	const operation = data.get('operation');
	const customer = member.customer_id;
	if (operation === 'link' || operation === 'refresh') {
		const link = operation === 'link';
		const target = link ? data.get('customer')?.trim() : customer;
		if (!/^cus_[A-Za-z0-9]+$/.test(target) || (link ? customer : !uniqueCustomer(member))) return stale();
		try {
			const result = await refreshCustomer(stripe, target, link ? id : null);
			if (result === 'conflicts') return fail(409, { error: 'Check that the email matches and the Stripe customer is unlinked.' });
			return { success: true, message: link ? 'Stripe customer linked.' : 'Subscription refreshed.' };
		} catch {
			return fail(502, { error: 'Could not refresh the customer. Verify the Stripe ID and settings.' });
		}
	}

	const requestId = data.get('request_id');
	const target = data.get('target');
	if (!uniqueCustomer(member) || data.get('confirm') !== 'yes' || data.get('customer') !== customer ||
		!/^[-0-9a-f]{36}$/.test(requestId) || !['cancel','renew','pay','refund'].includes(operation)) return stale();

	const db = getDb();
	const options = { idempotencyKey: 'makerpass-' + requestId };
	let submit, label, description;
	try {
		if (operation === 'cancel' || operation === 'renew') {
			if (!target || target !== member.subscription_id) return stale();
			const sub = await stripe.subscriptions.retrieve(target);
			const cancel = operation === 'cancel';
			if (stripeId(sub.customer) !== customer || sub.cancel_at_period_end === cancel ||
				!['active', 'trialing', 'past_due'].includes(sub.status) ||
				new Date(sub.current_period_end * 1000).toISOString() !== data.get('period') ||
				(sub.cancel_at && !sub.cancel_at_period_end)) return stale();

			label = cancel ? 'Cancel at period end' : 'Resume renewal';
			description = target + ' · ' + data.get('period');
			submit = async () => {
				const result = await stripe.subscriptions.update(target, { cancel_at_period_end: cancel }, options);
				return result.cancel_at_period_end === cancel ? 'confirmed' : 'check Stripe';
			};
		} else {
			if (!/^in_[A-Za-z0-9]+$/.test(target)) return stale();
			const invoice = await stripe.invoices.retrieve(target, { expand: ['charge'] });
			const summary = invoiceSummary(invoice, customer);
			if (summary?.operation !== operation || summary.amount !== Number(data.get('amount')) ||
				summary.currency !== data.get('currency') || summary.charge !== data.get('charge')) return stale();

			label = operation === 'pay' ? 'Invoice payment' : 'Refund';
			description = summary.displayAmount + ' · ' + target;
			submit = async () => {
				if (operation === 'pay') return (await stripe.invoices.pay(target, {}, options)).status;
				const refund = await stripe.refunds.create({ charge: summary.charge, amount: summary.amount }, options);
				return refund.status + ' · ' + refund.id;
			};
		}
	} catch {
		return fail(502, { error: 'Stripe could not verify these billing details. No request was submitted.' });
	}

	// Reserve before the network call. Never repeat a submitted form, including
	// after an ambiguous timeout. Stripe also deduplicates SDK retries.
	if (userDb.getById(id)?.customer_id !== customer) return stale();
	try {
		logActivity(id, label, description + ' · submitted', requestId);
	} catch (error) {
		if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return stale();
		throw error;
	}
	const record = status => db.prepare('UPDATE member_activity SET details = ? WHERE request_id = ?')
		.run(description + ' · ' + status, requestId);
	let status;
	try {
		status = await submit();
		record(status);
	} catch (error) {
		const declined = error.type === 'StripeCardError';
		record(declined ? 'payment failed' : 'unconfirmed');
		return fail(502, { error: declined ? 'Payment failed. Check the payment method in Stripe.' :
			'Could not confirm the result. Check Stripe before trying again.' });
	}

	let message = label + ' · ' + status;
	try {
		await refreshCustomer(stripe, customer);
	} catch {
		message += '. Refresh the subscription to update the local record.';
	}
	return { success: true, message };
}
