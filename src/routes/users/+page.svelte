<script>
	import { when } from '$lib/event-format.js';
	import { enhance } from '$app/forms';
	import Button from '$lib/components/Button.svelte';
	import MemberExport from '$lib/components/MemberExport.svelte';
	import Modal from '$lib/components/Modal.svelte';
	import { accessLabel, billingLabel } from '$lib/membership.js';

	export let data;
	export let form;
	let showAddModal = false;
	let showExport = false;
	let search = '';
	let filter = 'Current';

	function closeAddModal() {
		showAddModal = false;
		form = null;
	}

	function matches(member, group) {
		if (group === 'Archived') return !!member.archived_at;
		if (member.archived_at) return false;
		switch (group) {
			case 'Notifications on': return !!member.notifications;
			case 'Unsigned waivers': return !!member.unsigned;
			case 'Needs approval': return !!member.approval_pending;
			case 'On hold': return !member.enabled;
			case 'Billing hold': return accessLabel(member) === 'Billing hold';
			case 'Renewing soon': return !!member.renewing;
			case 'Ending': return !!member.cancel_at_period_end;
			case 'Local': return !member.customer_id;
			default: return true;
		}
	}

	$: query = search.trim().toLowerCase();
	$: members = data.users.filter(member => matches(member, filter) &&
		[member.name, member.email, member.subscription_type, member.customer_id]
			.some(value => value && value.toLowerCase().includes(query)));
</script>

<svelte:head><title>Members | MakerPass</title></svelte:head>

<div class="px-4 py-8 sm:px-0">
	<div class="flex flex-wrap items-center justify-between gap-3 mb-6">
		<h1 class="text-3xl font-bold text-gray-900">Members</h1>
		<div class="flex flex-wrap gap-3 items-center">
			<Button variant="secondary" on:click={() => showExport = true}>
				<svg class="mr-2 h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true">
					<path stroke-linecap="round" stroke-linejoin="round" d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>
				</svg>
				Export lists
			</Button>
			<Button on:click={() => showAddModal = true}>+ Add member</Button>
		</div>
	</div>

	<div class="flex flex-wrap gap-2 mb-5">
		{#each ['Current', 'Notifications on', 'Unsigned waivers', 'Needs approval', 'On hold', 'Billing hold', 'Renewing soon', 'Ending', 'Local', 'Archived'] as group}
			<button aria-pressed={filter === group} on:click={() => filter = group}
				class="rounded-full border px-3 py-1.5 text-sm font-medium {filter === group ? 'bg-gray-800 text-white border-gray-800' : 'bg-white border-gray-200 text-gray-700 hover:border-gray-400'}">
				{group} <span class="ml-1 opacity-75">{data.users.filter(member => matches(member, group)).length}</span>
			</button>
		{/each}
	</div>

	<div class="rounded-xl bg-white border border-gray-200 shadow-sm overflow-hidden">
		<div class="p-4 flex flex-wrap items-center justify-between gap-3 border-b border-gray-200">
			<input type="search" aria-label="Search members" placeholder="Search name, email, plan or Stripe ID"
				class="w-full sm:max-w-md rounded-md border-gray-300 text-sm" bind:value={search} />
			<span class="text-sm text-gray-500" aria-live="polite">{members.length} {members.length === 1 ? 'member' : 'members'}</span>
		</div>
		{#if form?.message && !showAddModal}<p class="notice" role="status">{form.message}</p>{/if}
		{#if form?.error && !showAddModal}<p class="p-4 text-red-700" role="alert">{form.error}</p>{/if}
		<div class="hidden md:grid grid-cols-12 bg-gray-50 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
			<span class="col-span-4">Member</span><span class="col-span-3">Membership</span>
			<span class="col-span-3">Access</span><span class="col-span-2">Actions</span>
		</div>
		{#each members as member (member.id)}
			<div class="flex items-center gap-2 md:grid md:grid-cols-12 md:gap-0 px-5 py-4 border-t border-gray-100 hover:bg-gray-50">
				<a class="flex-1 min-w-0 md:col-span-4 md:pr-3 group" href="/users/{member.id}">
					<div class="font-semibold text-gray-900 group-hover:underline truncate">{member.name}</div>
					<div class="text-sm text-gray-500 truncate">{member.email}</div>
					<div class="md:hidden text-xs text-gray-600 mt-1">{billingLabel(member)} · {accessLabel(member)}</div>
				</a>
				<div class="hidden md:block col-span-3 text-sm text-gray-900">
					<div>{billingLabel(member)}</div>
					{#if member.renewing || member.cancel_at_period_end}
						<p class="text-xs text-gray-600">{member.renewing ? 'Renews' : 'Ends'} {when(member.subscription_expires,data.timezone,{month:'short',day:'numeric'})}</p>
					{/if}
					<div class="text-xs text-gray-500 truncate pr-2">{member.subscription_type || ''}</div>
				</div>
				<div class="hidden md:block col-span-3 text-xs">
					<span class="inline-flex px-2 py-1 rounded-full font-medium {accessLabel(member) === 'Enabled' && member.permissions ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-700'}">
						{accessLabel(member) === 'Enabled' ? member.permissions + (member.permissions === 1 ? ' resource' : ' resources') : accessLabel(member)}
					</span>
				</div>
				{#if !member.archived_at}
					<div class="flex gap-2 flex-wrap col-span-2">
						{#if member.approval_pending}
							<form method="POST" action="?/approve" {@attach enhance()}>
								<button class="action text-xs" name="id" value={member.id} aria-label="Approve {member.name}">Approve</button>
							</form>
						{/if}
						<form method="POST" action="?/toggleStatus" {@attach enhance()}>
							<input type="hidden" name="id" value={member.id} />
							<input type="hidden" name="enabled" value={!member.enabled ? 'true' : 'false'} />
							<button class="rounded-md border border-gray-300 text-xs px-2 py-1.5 font-medium hover:bg-gray-100"
								aria-label="{member.enabled ? 'Hold' : 'Restore'} local access for {member.name}">{member.enabled ? 'Hold' : 'Release'}</button>
						</form>
					</div>
				{:else}
					<a class="text-sm underline" href="/users/{member.id}">View</a>
				{/if}
			</div>
		{:else}
			<p class="text-sm text-center text-gray-500 py-12">{data.users.length ? 'No members match this search and filter.' : 'Add your first member or sync subscriptions in Settings.'}</p>
		{/each}
	</div>
	<p class="mt-4 text-sm text-gray-500">A hold blocks QR access without changing billing. Linked members also need an active or trialing subscription.</p>
</div>

{#if showExport}
	<MemberExport {members} {filter} count={data.notificationCount} on:close={() => showExport = false}/>
{/if}

<!-- Add member Modal -->
<Modal isOpen={showAddModal} title="Add member" on:close={closeAddModal}>
	<form id="add-user-form" method="POST" action="?/create" {@attach enhance()}>
		<div class="space-y-4">
			{#if form?.error}<p class="text-sm text-red-700" role="alert">{form.error}</p>{/if}
			<div>
				<label for="name" class="block text-sm font-medium text-gray-700">Name</label>
				<input
					type="text"
					id="name"
					name="name"
					required
					class="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-offset-2 sm:text-sm"
				/>
			</div>

			<div>
				<label for="email" class="block text-sm font-medium text-gray-700">Email</label>
				<input
					type="email"
					id="email"
					name="email"
					required
					class="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-offset-2 sm:text-sm"
				/>
			</div>

			<div>
				<fieldset>
					<legend class="block text-sm font-medium text-gray-700 mb-2">Resource Access</legend>
					<div class="space-y-2 max-h-40 overflow-y-auto border border-gray-200 rounded-md p-2">
						{#each data.resources as resource}
							<label class="flex items-center">
								<input
									type="checkbox"
									name="resource_permissions"
									value={resource.id}
									class="rounded border-gray-300 text-indigo-600 shadow-sm focus:border-indigo-300 focus:ring focus:ring-indigo-200 focus:ring-opacity-50"
								/>
								<span class="ml-2 text-sm text-gray-700">
									{resource.name} ({resource.type})
								</span>
							</label>
						{/each}
					</div>
				</fieldset>
			</div>
		</div>
	</form>
	
	<div slot="footer" class="flex flex-col sm:flex-row gap-3 sm:justify-end">
		<Button variant="secondary" on:click={closeAddModal} fullWidth class="sm:w-auto">
			Cancel
		</Button>
		<Button variant="primary" type="submit" form="add-user-form" fullWidth class="sm:w-auto">
			Add member
		</Button>
	</div>
</Modal>
