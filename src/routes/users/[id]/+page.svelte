<script>
	import TrainingRecord from '$lib/components/TrainingRecord.svelte';
	import MemberOnboarding from '$lib/components/MemberOnboarding.svelte';
	import { enhance } from '$app/forms';
	import { accessLabel, hasCard } from '$lib/membership.js';
	import { formatDateTimeShort } from '$lib/utils/datetime.js';
	import MemberBilling from '$lib/components/MemberBilling.svelte';
	import Breadcrumb from '$lib/components/Breadcrumb.svelte';
	
	export let data;
	export let form;

	let editMode = false;

	function fields(member) {
		return {
			name: member.name, email: member.email, rfid: hasCard(member) ? member.rfid : '',
			enabled: member.enabled ? 'true' : 'false', address: member.address || ''
		};
	}

	$: formValues = fields(data.user);
	$: if (form?.success) editMode = false;

	function toggleEditMode() {
		formValues = fields(data.user);
		editMode = !editMode;
	}

	function formatDate(dateString) {
		return formatDateTimeShort(dateString, data.timezone) || '—';
	}

	// Check if user has specific permission
	function hasPermission(resourceId) {
		return data.user.permissions.some(p => p.id === resourceId);
	}
</script>

<svelte:head>
	<title>{data.user.name} - Members - MakerPass Dashboard</title>
</svelte:head>

<div class="px-4 py-6 sm:px-0">
	<div class="py-2">
		<!-- Header with breadcrumb -->
		<div class="mb-6">
			<Breadcrumb items={[
				{ href: '/users', label: 'Members' },
				{ label: data.user.name }
			]} />

			<div class="flex flex-col sm:flex-row sm:items-center sm:justify-between space-y-4 sm:space-y-0">
				<div>
					<h1 class="text-2xl sm:text-3xl font-bold text-gray-900">{data.user.name}</h1>
					<p class="text-gray-600 mt-1">{data.user.email}</p>
				</div>
				<div class="flex items-center space-x-3">
					<span class="px-3 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-800">{accessLabel(data.user)}</span>
					<button
						on:click={toggleEditMode}
						class="btn-primary px-4 py-2 text-sm font-medium text-white rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-offset-2"
					>
						{editMode ? 'Cancel Edit' : 'Edit member'}
					</button>
				</div>
			</div>
		</div>

		{#if form?.error}
			<div class="mb-6 rounded-md bg-red-50 p-4">
				<div class="text-sm text-red-700">
					{form.error}
				</div>
			</div>
		{/if}

		{#if form?.message && !form?.success}<p class="notice mb-4">{form.message}</p>{/if}
		{#if form?.success}
			<div class="mb-6 rounded-md bg-green-50 p-4">
				<div class="text-sm text-green-700">
					{form.message}
				</div>
			</div>
		{/if}

		<div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
			<!-- Main Info -->
			<div class="lg:col-span-2 space-y-6">
				<!-- Member details -->
				<div class="bg-white rounded-lg shadow-sm border border-gray-200">
					<div class="px-6 py-4 border-b border-gray-200">
						<h2 class="text-lg font-semibold text-gray-900">Member details</h2>
					</div>
					<div class="p-6">
						{#if editMode}
							<form method="POST" action="?/updateUser" use:enhance class="space-y-4">
								<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
									<div>
										<label for="name" class="block text-sm font-medium text-gray-700 mb-2">Name</label>
										<input
											type="text"
											id="name"
											name="name"
											bind:value={formValues.name}
											required
											class="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
										/>
									</div>
									<div>
										<label for="email" class="block text-sm font-medium text-gray-700 mb-2">Email</label>
										<input
											type="email"
											id="email"
											name="email"
											bind:value={formValues.email}
											required
											class="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
										/>
									</div>
								</div>

								<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
									<div>
										<label for="rfid" class="block text-sm font-medium text-gray-700 mb-2">RFID (leave blank to unassign)</label>
										<input
											type="text"
											id="rfid"
											name="rfid"
											bind:value={formValues.rfid}
											maxlength="8"
											class="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
										/>
									</div>
									<div>
										<label for="enabled" class="block text-sm font-medium text-gray-700 mb-2">Local access</label>
										<select
											id="enabled"
											name="enabled"
											bind:value={formValues.enabled}
											class="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
										>
											<option value="true">Enabled</option>
											<option value="false">On hold</option>
										</select>
									</div>
								</div>

								<div>
									<label for="address" class="block text-sm font-medium text-gray-700 mb-2">Address</label>
									<textarea
										id="address"
										name="address"
										rows="3"
										bind:value={formValues.address}
										class="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
										placeholder="Enter address (optional)"
									></textarea>
								</div>

								<!-- Resource Access within the form -->
								<fieldset>
									<legend class="block text-sm font-medium text-gray-700 mb-2">Resource Access</legend>
									<div class="space-y-3 max-h-64 overflow-y-auto border border-gray-200 rounded-md p-4">
										{#each data.allResources as resource}
											<label class="flex items-start space-x-3">
												<input
													type="checkbox"
													name="resource_permissions"
													value={resource.id}
													checked={hasPermission(resource.id)}
													class="mt-1 rounded border-gray-300 text-blue-600 shadow-sm focus:border-blue-300 focus:ring focus:ring-blue-200 focus:ring-opacity-50"
												/>
												<div class="min-w-0 flex-1">
													<div class="text-sm font-medium text-gray-900">{resource.name}</div>
													<div class="text-xs text-gray-500">{resource.type}</div>
													{#if resource.description}
														<div class="text-xs text-gray-400 mt-1">{resource.description}</div>
													{/if}
												</div>
											</label>
										{/each}
									</div>
								</fieldset>

								<div class="flex justify-end space-x-3">
									<button
										type="button"
										on:click={toggleEditMode}
										class="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-200 rounded-md hover:bg-gray-300"
									>
										Cancel
									</button>
									<button
										type="submit"
										class="btn-primary px-4 py-2 text-sm font-medium text-white rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-offset-2"
									>
										Save Changes
									</button>
								</div>
							</form>
						{:else}
							<div class="grid grid-cols-1 sm:grid-cols-2 gap-6">
								<div>
									<dt class="text-sm font-medium text-gray-500">Name</dt>
									<dd class="text-sm text-gray-900 mt-1">{data.user.name}</dd>
								</div>
								<div>
									<dt class="text-sm font-medium text-gray-500">Email</dt>
									<dd class="text-sm text-gray-900 mt-1">{data.user.email}</dd>
								</div>
								<div>
									<dt class="text-sm font-medium text-gray-500">RFID</dt>
									<dd class="text-sm text-gray-900 mt-1 font-mono bg-gray-50 px-2 py-1 rounded">
										{hasCard(data.user) ? data.user.rfid : 'Unassigned'}
									</dd>
								</div>
								<div>
									<dt class="text-sm font-medium text-gray-500">Status</dt>
									<dd class="mt-1">
										<span class="px-3 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-800">{accessLabel(data.user)}</span>
									</dd>
								</div>
								{#if data.user.address}
									<div class="sm:col-span-2">
										<dt class="text-sm font-medium text-gray-500">Address</dt>
										<dd class="text-sm text-gray-900 mt-1">{data.user.address}</dd>
									</div>
								{/if}
								<div>
									<dt class="text-sm font-medium text-gray-500">Created</dt>
									<dd class="text-sm text-gray-900 mt-1">{formatDate(data.user.created_at)}</dd>
								</div>
								<div>
									<dt class="text-sm font-medium text-gray-500">Last Updated</dt>
									<dd class="text-sm text-gray-900 mt-1">{formatDate(data.user.updated_at)}</dd>
								</div>
							</div>
						{/if}
					</div>
				</div>

				{#if !editMode}
					{#key data.user.id}
						<MemberBilling member={data.user} billing={data.billing} enabled={data.stripeEnabled} timezone={data.timezone} live={data.live} />
					{/key}
				{/if}

				{#if data.machineTraining.length}
					<section class="panel stack">
						<h2 class="subheading">Machine training</h2>
						{#each data.machineTraining as record (record.requirement_id)}
							<div class="border-t pt-3 stack">
								<a href="/resources/{record.machine_key}" class="textlink">{record.machine}</a>
								<TrainingRecord {record} member={data.user} />
							</div>
						{/each}
					</section>
				{/if}
				<MemberOnboarding {data} {form}/>
				<section class="panel stack">
					<h2 class="subheading">Events &amp; classes</h2>
					{#each data.registrations as ticket}
						<a class="row border-t pt-3" href="/events/{ticket.event_id}">
							<div><strong>{ticket.title}</strong><p class="muted">{ticket.kind} · {formatDate(ticket.starts_at)}</p></div>
							<span class="tag" class:good={ticket.checked_in_at}>{ticket.checked_in_at ? 'Attended' : ticket.status}</span>
						</a>
					{:else}<p class="muted">No event registrations yet.</p>{/each}
				</section>

				<!-- Resource Access (View Only) -->
				<div class="bg-white rounded-lg shadow-sm border border-gray-200">
					<div class="px-6 py-4 border-b border-gray-200">
						<h2 class="text-lg font-semibold text-gray-900">Assigned resources</h2>
					</div>
					<div class="p-6">
						<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
							{#each data.user.permissions as permission}
								<div class="flex items-center space-x-3 p-3 bg-gray-50 rounded-lg">
									<div class="flex-shrink-0">
										<div class="w-8 h-8 bg-green-100 rounded-full flex items-center justify-center">
											<svg class="w-4 h-4 text-green-600" fill="currentColor" viewBox="0 0 20 20">
												<path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" />
											</svg>
										</div>
									</div>
									<div class="min-w-0 flex-1">
										<div class="text-sm font-medium text-gray-900">{permission.name}</div>
										<div class="text-xs text-gray-500">{permission.type}</div>
										{#if data.machineTraining.some(t => t.resource_id === permission.id && !t.trained)}
											<p class="text-xs text-amber-800">Training required</p>
										{/if}
									</div>
								</div>
							{:else}
								<div class="col-span-full text-center py-8">
									<div class="text-gray-400">
										<svg class="mx-auto h-12 w-12 mb-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
											<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
										</svg>
									</div>
									<h3 class="text-sm font-medium text-gray-900">No Resource Access</h3>
									<p class="text-sm text-gray-500">This user doesn't have access to any resources.</p>
								</div>
							{/each}
						</div>
					</div>
				</div>
			</div>

			<!-- Sidebar -->
			<div class="space-y-6">
				<section class="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
					<h2 class="font-semibold text-gray-900 mb-4">Member history</h2>
					{#each data.history as event}
						<div class="text-sm py-3 border-t border-gray-100">
							<p class="font-medium">{event.action}</p>
							<p class="text-gray-600 break-words">{event.details}</p>
							<p class="text-xs text-gray-500 mt-1">{formatDate(event.created_at)}</p>
						</div>
					{:else}
						<p class="text-sm text-gray-500">No changes recorded yet.</p>
					{/each}
				</section>
				<div class="bg-white rounded-lg shadow-sm border border-gray-200">
					<div class="px-6 py-4 border-b border-gray-200">
						<h3 class="text-lg font-semibold text-gray-900">Recent access</h3>
					</div>
					<div class="p-6">
						{#if data.recentActivity.length > 0}
							<div class="space-y-3">
								{#each data.recentActivity as activity}
									<div class="flex items-center space-x-3">
										<div class="flex-shrink-0">
											<div class="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center">
												<svg class="w-4 h-4 text-blue-600" fill="currentColor" viewBox="0 0 20 20">
													<path fill-rule="evenodd" d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z" clip-rule="evenodd" />
												</svg>
											</div>
										</div>
										<div class="min-w-0 flex-1">
											<div class="text-sm font-medium text-gray-900">{activity.resource_name}</div>
											<div class="text-xs text-gray-500">{activity.reason}</div>
											<div class="text-xs text-gray-400">{formatDate(activity.timestamp)}</div>
										</div>
									</div>
								{/each}
							</div>
						{:else}
							<div class="text-center py-6">
								<div class="text-gray-400">
									<svg class="mx-auto h-8 w-8 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
										<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
									</svg>
								</div>
								<p class="text-sm text-gray-500">No recent activity</p>
							</div>
						{/if}
					</div>
				</div>

				<section class="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
					<h3 class="font-semibold text-gray-900">Member record</h3>
					{#if !data.user.archived_at}
						<form method="POST" action="?/invite" use:enhance class="mt-3 pb-4 border-b">
							<button class="secondary">Create sign-in code</button>
							{#if form?.invite}
								<p class="muted mt-2">Share only with {form.invite.email} via their verified inbox.</p>
								<textarea class="input" rows="4" readonly value={form.invite.message}></textarea>
							{/if}
						</form>
					{/if}
					<p class="text-sm text-gray-600 my-3">
						Archiving blocks access and keeps this member’s history. Stripe billing continues until canceled separately.
					</p>
					<form method="POST" action="?/archive" use:enhance>
						<input type="hidden" name="archive" value={data.user.archived_at ? 'no' : 'yes'} />
						<button class="text-sm font-medium text-blue-700 hover:underline">{data.user.archived_at ? 'Restore member' : 'Archive member'}</button>
					</form>
				</section>
			</div>
		</div>
	</div>
</div>
