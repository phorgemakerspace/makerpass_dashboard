<script>
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import Modal from './Modal.svelte';
	import { accessLabel, billingLabel } from '$lib/membership.js';
	import { downloadCsv } from '$lib/csv.js';

	export let members;
	export let filter;
	export let count;
	let busy = false, error = '', message = '', fallback = '';

	function exportMembers() {
		downloadCsv('makerpass-members.csv', [
			['Member ID','Name','Email','Joined (UTC)','Membership','Plan','Billing period end','Access','Email notifications'],
			...members.map(member => [
				member.id, member.name, member.email, member.created_at, billingLabel(member),
				member.subscription_type, member.subscription_expires, accessLabel(member), member.notifications ? 'On' : 'Off'
			])
		]);
	}

	async function exportEmails(copy) {
		busy = true;
		error = message = fallback = '';
		try {
			const response = await fetch('/users/notification-emails', {cache:'no-store',redirect:'error'});
			if (!response.ok) throw new Error();
			const {emails} = await response.json();
			count = emails.length;
			if (!emails.length) {
				message = 'No one has opted in yet.';
			} else if (copy) {
				const addresses = emails.join(', ');
				try {
					await navigator.clipboard.writeText(addresses);
					message = 'Copied ' + emails.length + (emails.length === 1 ? ' address' : ' addresses') + ' for Gmail Bcc.';
				} catch {
					fallback = addresses;
				}
			} else {
				downloadCsv('makerpass-notification-emails.csv', [['Email'], ...emails.map(email => [email])]);
			}
		} catch {
			error = 'Could not load current email preferences. Refresh and sign in again.';
		} finally {
			busy = false;
		}
	}

	function recordRequest({ formElement }) {
		error = message = fallback = '';
		busy = true;
		return async ({ result, update }) => {
			try {
				if (result.type === 'success') {
					formElement.reset();
					message = result.data.message;
					await invalidateAll();
				} else if (result.type === 'redirect') {
					await update();
				} else {
					error = result.data?.error || 'Unable to save this request.';
				}
			} finally { busy = false; }
		};
	}
</script>

<Modal isOpen title="Export lists" size="large" on:close>
	<div class="stack">
		<section class="stack gap-2">
			<div class="row">
				<h4 class="subheading">Member list</h4>
				<span class="tag">{filter} · {members.length}</span>
			</div>
			<p class="muted">Exports the current search and filter for staff records. This can include people who opted out of email.</p>
			<button class="secondary self-start" disabled={!members.length} on:click={exportMembers}>Download member CSV</button>
		</section>
		<section class="border-t pt-4 stack gap-3">
			<div class="row">
				<h4 class="subheading">Email notifications</h4>
				<span class="tag good">{count} opted in</span>
			</div>
			<p class="muted">All opted-in addresses, including guests. Member filters don’t apply. Get a fresh list before each mailing and use Gmail’s Bcc field.</p>
			<div class="flex flex-wrap gap-2">
				<button class="action" disabled={busy} on:click={() => exportEmails(true)}>Copy for Gmail Bcc</button>
				<button class="secondary" disabled={busy} on:click={() => exportEmails(false)}>Download email CSV</button>
			</div>
			{#if fallback}
				<label class="field">Copy these addresses into Bcc<textarea readonly rows="3" value={fallback} on:focus={e => e.currentTarget.select()}></textarea></label>
			{/if}
			<details>
				<summary class="cursor-pointer text-sm font-medium">Record an email preference request</summary>
				<form method="POST" action="?/consent" use:enhance={recordRequest} class="mt-3 stack gap-3">
					<label class="field">Email address<input type="email" name="email" required maxlength="254"/></label>
					<label class="muted"><input class="mr-2" type="checkbox" name="confirmed"/>I have an explicit request to opt in.</label>
					<div class="flex gap-2">
						<button class="caution" name="choice" value="remove" disabled={busy}>Opt out</button>
						<button class="secondary" name="choice" value="add" disabled={busy}>Opt in</button>
					</div>
				</form>
			</details>
			{#if message}<p class="notice" role="status">{message}</p>{/if}
			{#if error}<p class="problem" role="alert">{error}</p>{/if}
		</section>
	</div>
</Modal>
