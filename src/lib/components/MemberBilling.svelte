<script>
	import { enhance } from '$app/forms';
	import { billingLabel } from '$lib/membership.js';
	import { formatDateTimeShort } from '$lib/utils/datetime.js';
	import Button from './Button.svelte';
	import Modal from './Modal.svelte';

	export let member;
	export let billing;
	export let enabled;
	export let timezone;
	export let live;
	let selection = null;
	let busy = false;

	function review(operation, invoice = null) {
		const period = formatDateTimeShort(member.subscription_expires, timezone);
		const choices = {
			cancel: ['Cancel at period end', 'Stop renewal of ' + member.subscription_type + ' on ' + period + '. No refund will be issued.'],
			renew: ['Resume renewal', 'Remove the scheduled cancellation. Automatic billing will continue after ' + period + '.'],
			pay: ['Collect ' + invoice?.displayAmount, 'Ask Stripe to charge the saved payment method for invoice ' + invoice?.number + ' now.'],
			refund: ['Refund ' + invoice?.displayAmount, 'Refund the full remaining charge for invoice ' + invoice?.number + '. The subscription will continue unchanged.']
		};
		const [title, description] = choices[operation];
		selection = { operation, invoice, title, description };
	}

	function submit({ cancel }) {
		if (busy) return cancel();
		busy = true;
		return async ({ update }) => {
			try {
				await update({ reset: false });
			} finally {
				selection = null;
				busy = false;
			}
		};
	}
</script>

<section class="bg-white rounded-lg shadow-sm border border-gray-200 p-5 sm:p-6 space-y-4 text-sm">
	<div class="flex justify-between gap-2 items-center">
		<h2 class="text-lg font-semibold text-gray-900">Membership &amp; billing</h2>
		{#if enabled}
			<span class="text-xs font-medium rounded-full px-2 py-1 {live ? 'bg-amber-100 text-amber-900' : 'bg-indigo-50 text-indigo-800'}">
				{live ? 'Stripe live' : 'Stripe test'}
			</span>
		{/if}
	</div>
	{#if member.customer_id}
		<div class="rounded-md bg-gray-50 p-4 space-y-1 break-words">
			<p class="font-semibold">{member.subscription_type || 'Subscription'} · {billingLabel(member)}</p>
			{#if member.subscription_expires}
				<p>{member.cancel_at_period_end ? 'Scheduled end' : 'Period end'} · {formatDateTimeShort(member.subscription_expires, timezone)}</p>
			{/if}
			<p class="text-xs text-gray-500">{member.customer_id} {member.subscription_id || ''}</p>
		</div>
		{#if enabled}
			<div class="flex flex-wrap items-center gap-3">
				<form method="POST" action="?/billing" {@attach enhance(submit)}>
					<input type="hidden" name="operation" value="refresh" />
					<Button size="small" type="submit" variant="secondary" disabled={busy}>{busy ? 'Updating…' : 'Refresh from Stripe'}</Button>
				</form>
				{#if billing?.requestId && member.subscription_id && ['active','trialing','past_due'].includes(member.subscription_status)}
					<button disabled={busy} class="font-medium text-blue-700 hover:underline" on:click={() => review(member.cancel_at_period_end ? 'renew' : 'cancel')}>
						{member.cancel_at_period_end ? 'Resume renewal' : 'Cancel at period end'}
					</button>
				{/if}
			</div>
			<h3 class="font-medium pt-2">Recent subscription invoices</h3>
			{#if billing?.error}
				<p role="alert" class="text-red-700">{billing.error}</p>
			{:else}
				{#each billing.invoices as invoice}
					<div class="flex flex-wrap items-center justify-between border-t border-gray-100 pt-3 gap-2">
						<div>
							<p class="font-medium">{invoice.total} · <span class="capitalize">{invoice.status}</span></p>
							<p class="text-xs text-gray-500 break-all">{invoice.number} · {formatDateTimeShort(invoice.date, timezone)}</p>
						</div>
						{#if invoice.operation}
							<Button disabled={busy} variant="secondary" size="small" on:click={() => review(invoice.operation, invoice)}>
								{invoice.operation === 'pay' ? 'Collect' : 'Refund'} {invoice.displayAmount}
							</Button>
						{/if}
					</div>
				{:else}
					<p class="text-gray-500">No subscription invoices among the latest 20 invoices.</p>
				{/each}
			{/if}
		{/if}
	{:else if enabled}
		<p class="text-gray-600">Link a Stripe customer with this member’s email. QR access will then require an active or trialing subscription.</p>
		<form method="POST" action="?/billing" {@attach enhance(submit)} class="flex gap-2 flex-wrap">
			<input type="hidden" name="operation" value="link" />
			<input name="customer" aria-label="Stripe customer ID" required placeholder="cus_…" class="flex-1 min-w-0 text-sm rounded-md border-gray-300" />
			<Button type="submit" variant="secondary" disabled={busy}>{busy ? 'Linking…' : 'Link customer'}</Button>
		</form>
	{/if}
	{#if !enabled}
		<p class="text-gray-600">Billing updates are off. <a href="/settings" class="underline">Configure Stripe in Settings</a>.</p>
	{/if}
</section>

<Modal isOpen={!!selection} title={selection?.title} on:close={() => { if (!busy) selection = null; }}>
	{#if selection}
		<p class="text-sm font-semibold">{member.name} · {live ? 'Live transaction' : 'Test mode'}</p>
		<p class="text-sm text-gray-600 break-all">{member.email} · {member.customer_id}</p>
		<p class="mt-4 text-sm">{selection.description}</p>
		<form method="POST" action="?/billing" {@attach enhance(submit)} class="mt-6 flex justify-end gap-2">
			<input type="hidden" name="operation" value={selection.operation} />
			<input type="hidden" name="customer" value={member.customer_id} />
			<input type="hidden" name="target" value={selection.invoice?.id || member.subscription_id} />
			<input type="hidden" name="period" value={member.subscription_expires} />
			<input type="hidden" name="request_id" value={billing.requestId} />
			<input type="hidden" name="amount" value={selection.invoice?.amount} />
			<input type="hidden" name="currency" value={selection.invoice?.currency} />
			<input type="hidden" name="charge" value={selection.invoice?.charge} />
			<input type="hidden" name="confirm" value="yes" />
			<Button variant="secondary" disabled={busy} on:click={() => selection = null}>Go back</Button>
			<Button type="submit" variant="danger" disabled={busy}>{busy ? 'Submitting…' : 'Confirm'}</Button>
		</form>
	{/if}
</Modal>
