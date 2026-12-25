<script>
	import OnboardingSettings from '$lib/components/OnboardingSettings.svelte';
	import WelcomeSettings from '$lib/components/WelcomeSettings.svelte';
	import WaiverSettings from '$lib/components/WaiverSettings.svelte';
	import { deserialize, enhance } from '$app/forms';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { browser } from '$app/env';
	import ThemeSettings from '$lib/components/ThemeSettings.svelte';
	import TabNavigation from '$lib/components/TabNavigation.svelte';
	import Modal from '$lib/components/Modal.svelte';
	import Button from '$lib/components/Button.svelte';
	
	export let data;
	export let form;

	// Named actions should preserve the current settings tab.
	const saveSettings = enhance(() => ({ update }) => update({ navigate: false }));

	// Tab management
	let activeTab = page.url.searchParams.get('tab') || 'onboarding';
	
	$: tabs = [
		{ 
			id: 'onboarding',
			label: 'Onboarding',
			icon: '<svg class="mr-3 h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>'
		},
		{
			id: 'waivers',
			label: 'Waivers',
			icon: '<svg class="mr-3 h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linejoin="round" stroke-width="2" d="M5 3h10l4 4v14H5zM9 10h6M9 14h6M9 18h3"/></svg>'
		},
		{
			id: 'welcome',
			label: 'Welcome email',
			icon: '<svg class="mr-3 h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>'
		},
		{ 
			id: 'theme', 
			label: 'Theme',
			icon: '<svg class="mr-3 h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.53 16.122a3 3 0 00-5.78 1.128 2.25 2.25 0 01-2.4 2.245 4.5 4.5 0 008.4-2.245c0-.399-.078-.78-.22-1.128zm0 0a15.998 15.998 0 003.388-1.62m-5.043-.025a15.994 15.994 0 011.622-3.395m3.42 3.42a15.995 15.995 0 004.764-4.648l3.876-5.814a1.151 1.151 0 00-1.597-1.597L14.146 6.32a15.996 15.996 0 00-4.649 4.763m3.42 3.42a6.776 6.776 0 00-3.42-3.42" /></svg>'
		},
		{ 
			id: 'data', 
			label: 'Data',
			icon: '<svg class="mr-3 h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4" /></svg>'
		},
		{ 
			id: 'maintenance', 
			label: 'Maintenance',
			icon: '<svg class="mr-3 h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>'
		},
		{ 
			id: 'reset', 
			label: 'Reset',
			icon: '<svg class="mr-3 h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>'
		},
		{ 
			id: 'stripe', 
			label: 'Stripe',
			icon: '<svg class="mr-3 h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" /></svg>'
		}
	];
	
	$: if (!tabs.some(tab => tab.id === activeTab)) activeTab = 'onboarding';

	function handleTabChange(event) {
		form = null;
		activeTab = event.detail.activeTab;
		const url = new URL(page.url);
		url.searchParams.set('tab', activeTab);
		goto(url, { shallow: true, replace: true, state: page.state });
	}

	// Maintenance threshold slider
	let maintenanceThreshold = data.maintenanceThreshold || 75;
	let timezone = data.timezone || 'America/New_York';
	
	// Sync with server data when it changes (after form submissions)
	$: {
		if (data.maintenanceThreshold !== undefined) {
			maintenanceThreshold = data.maintenanceThreshold;
		}
		if (data.timezone !== undefined) {
			timezone = data.timezone;
		}
	}

	// Stripe sync modal state
	let showSyncModal = false;
	let syncInProgress = false;
	let syncMessage = '';
	let syncStats = null;
	let syncError = '';

	let includeHistory = false;
	let previewSync = true;

	async function startStripeSync(preview = true) {
		if (syncInProgress) return;
		previewSync = preview;
		showSyncModal = true;
		syncInProgress = true;
		syncMessage = preview ? 'Reading subscriptions from Stripe…' : 'Updating MakerPass members…';
		syncStats = null;
		syncError = '';
		const fd = new FormData();
		fd.append('mode', preview ? 'preview' : 'apply');
		fd.append('scope', includeHistory ? 'all' : 'active');
		try {
			const res = await fetch('?/syncStripeUsers', { method: 'POST', headers: { accept: 'application/json' }, body: fd });
			const out = deserialize(await res.text());
			const payload = out?.data ?? out;
			if (out.type !== 'success') {
				syncError = payload?.error || 'Failed to sync users from Stripe';
				syncMessage = 'Sync failed';
			} else {
				syncStats = payload?.stats || null;
				syncMessage = payload.message;
			}
		} catch (e) {
			syncError = 'Network error during sync';
			syncMessage = 'Sync failed';
		} finally {
			syncInProgress = false;
		}
	}
</script>

<svelte:head>
	<title>Settings - MakerPass Dashboard</title>
</svelte:head>

<div class="px-4 py-6 sm:px-0">
	<div class="border-4 border-dashed border-gray-200 rounded-lg p-4 sm:p-8">
		<div class="mb-6 sm:mb-8">
			<h1 class="text-2xl sm:text-3xl font-bold text-gray-900">Settings</h1>
			<p class="text-gray-600 mt-2 text-sm sm:text-base">Configure your MakerPass dashboard settings</p>
		</div>

		{#if form?.error}
			<div class="mb-4 rounded-md bg-red-50 p-4">
				<div class="text-sm text-red-700">
					{form.error}
				</div>
			</div>
		{/if}

		{#if form?.message}
			<div class="mb-4 rounded-md bg-green-50 p-4">
				<div class="text-sm text-green-700">
					{form.message}
				</div>
			</div>
		{/if}

		<!-- Settings Layout with Tabs -->
		<div class="flex flex-col lg:flex-row gap-6 min-w-0">
			<!-- Tab Navigation -->
			<div class="lg:w-64 flex-shrink-0 min-w-0">
				<!-- Mobile horizontal tabs -->
				<div class="lg:hidden mb-4">
					<TabNavigation 
						{tabs} 
						{activeTab} 
						orientation="horizontal"
						variant="underline"
						on:change={handleTabChange}
					/>
				</div>

				<!-- Desktop vertical tabs -->
				<div class="hidden lg:block">
					<TabNavigation 
						{tabs} 
						{activeTab} 
						orientation="vertical"
						variant="pills"
						on:change={handleTabChange}
					/>
				</div>
			</div>

			<!-- Tab Content -->
			<div class="flex-1 min-w-0">
				{#if activeTab === 'onboarding'}
					<OnboardingSettings {data}/>
				{:else if activeTab === 'waivers'}
					<WaiverSettings {data}/>
				{:else if activeTab === 'welcome'}
					<WelcomeSettings {data}/>
				{/if}

				{#if activeTab === 'theme'}
					<ThemeSettings {data}/>
				{/if}

				<!-- Data Retention Section -->
				{#if activeTab === 'data'}
					<div class="bg-white p-4 sm:p-6 rounded-lg shadow">
						<h2 class="text-lg font-medium text-gray-900 mb-4">Data Retention</h2>
						<p class="text-sm text-gray-600 mb-4">Configure how long to keep historical data before automatic cleanup.</p>
						<form method="POST" action="?/updateRetentionSettings" {@attach saveSettings} class="space-y-4">
							<input type="hidden" name="admin_id" value={data.adminId} />
							<div>
									<label for="access_log_retention_days" class="block text-sm font-medium text-gray-700 mb-2">
										Access Log Retention (Days)
									</label>
									<input
										type="number"
										id="access_log_retention_days"
										name="access_log_retention_days"
										value={data.accessLogRetentionDays}
										min="1"
										max="3650"
										required
										class="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"/>
									<p class="text-xs text-gray-500 mt-1">Default: 90 days. Access logs older than this will be automatically deleted.</p>
							</div>
							<div>
								<label for="maintenance_log_retention_days" class="block text-sm font-medium text-gray-700 mb-2">
									Maintenance Log Retention (Days)
								</label>
								<input
									type="number"
									id="maintenance_log_retention_days"
									name="maintenance_log_retention_days"
									value={data.maintenanceLogRetentionDays}
									min="1"
									max="3650"
									required
									class="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"/>
								<p class="text-xs text-gray-500 mt-1">Default: 180 days. Maintenance events older than this will be automatically deleted.</p>
							</div>

							<div class="flex flex-col sm:flex-row space-y-2 sm:space-y-0 sm:space-x-2">
								<button
									type="submit"
									class="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500">
										Update Retention Settings
								</button>
							</div>
						</form>
					</div>

					<!-- Manual Cleanup Section -->
					<div class="mt-6 pt-6 border-t border-gray-200">
						<h3 class="text-md font-medium text-gray-900 mb-2">Manual Cleanup</h3>
						<p class="text-sm text-gray-600 mb-4">
							Clean up old data immediately based on current retention settings. 
							This will delete access logs older than {data.accessLogRetentionDays} days and maintenance events older than {data.maintenanceLogRetentionDays} days.
						</p>
				
						<!-- Data Statistics -->
						<div class="bg-gray-50 rounded-lg p-4 mb-4">
							<h4 class="text-sm font-medium text-gray-900 mb-3">Current Data Usage</h4>
							<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
								<div class="text-center">
									<div class="text-lg font-bold text-blue-600">{data.dataStatistics.accessLogs.total.toLocaleString()}</div>
									<div class="text-gray-500">Total Access Logs</div>
								</div>
							<div class="text-center">
								<div class="text-lg font-bold text-green-600">{data.dataStatistics.maintenanceEvents.total.toLocaleString()}</div>
								<div class="text-gray-500">Total Maintenance Events</div>
							</div>
							<div class="text-center">
								<div class="text-lg font-bold text-purple-600">{data.dataStatistics.totalRecords.toLocaleString()}</div>
								<div class="text-gray-500">Total Records</div>
							</div>
							<div class="text-center">
								<div class="text-lg font-bold text-gray-600">{(data.dataStatistics.databaseSize / 1024 / 1024).toFixed(1)} MB</div>
								<div class="text-gray-500">Database Size</div>
							</div>
						</div>
					
						{#if data.dataStatistics.accessLogs.oldest || data.dataStatistics.maintenanceEvents.oldest}
							<div class="mt-3 pt-3 border-t border-gray-200 text-xs text-gray-600">
								{#if data.dataStatistics.accessLogs.oldest}
									<div>Oldest access log: {new Date(data.dataStatistics.accessLogs.oldest).toLocaleDateString()}</div>
								{/if}
								{#if data.dataStatistics.maintenanceEvents.oldest}
									<div>Oldest maintenance event: {new Date(data.dataStatistics.maintenanceEvents.oldest).toLocaleDateString()}</div>
								{/if}
							</div>
						{/if}
					</div>
				
					<form method="POST" action="?/cleanupOldData" {@attach enhance(({ cancel }) => {
						if (!confirm('Are you sure you want to permanently delete old data? This action cannot be undone.')) return cancel();
						return ({ update }) => update({ navigate: false });
					})}>
						<input type="hidden" name="admin_id" value={data.adminId} />
						<button
						type="submit"
						class="px-4 py-2 bg-orange-600 text-white text-sm font-medium rounded-md hover:bg-orange-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-orange-500"
					>
						Clean Up Old Data Now
						</button>
					</form>
				
					{#if form?.cleanupResult}
						<div class="mt-4 p-3 bg-green-50 border border-green-200 rounded-md">
							<div class="text-sm text-green-800">
								<strong>Cleanup Summary:</strong>
								<br />
								• {form.cleanupResult.accessLogsDeleted} access logs deleted
								<br />
								• {form.cleanupResult.maintenanceEventsDeleted} maintenance events deleted
								<br />
								• Total: {form.cleanupResult.totalDeleted} records removed
							</div>
						</div>
					{/if}
					</div>
				{/if}

				<!-- Maintenance Settings Section -->
				{#if activeTab === 'maintenance'}
					<div class="bg-white p-4 sm:p-6 rounded-lg shadow">
						<h2 class="text-lg font-medium text-gray-900 mb-4">Maintenance Settings</h2>
						<p class="text-sm text-gray-600 mb-4">Configure maintenance task display settings.</p>
						
						<form method="POST" action="?/updateMaintenanceThreshold" {@attach saveSettings} class="space-y-4">
							<input type="hidden" name="admin_id" value={data.adminId} />
							<div>
								<label for="maintenance_threshold" class="block text-sm font-medium text-gray-700 mb-2">
									Maintenance Completion Threshold
								</label>
								<div class="flex items-center space-x-3">
									<input
										type="range"
										id="maintenance_threshold"
										name="maintenance_threshold"
										min="0"
										max="100"
										step="5"
										bind:value={maintenanceThreshold}
										class="flex-1 h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer slider"
									/>
									<div class="flex items-center space-x-2">
										<span class="text-sm font-medium text-gray-900 min-w-[3rem] text-right">
											{maintenanceThreshold}%
										</span>
									</div>
								</div>
								<p class="mt-2 text-sm text-gray-500">
									Show maintenance tasks completed by at least this percentage of users. Lower values show more tasks, higher values show fewer tasks that need attention.
								</p>
							</div>
							<div class="flex justify-end">
								<button
									type="submit"
									class="btn-primary px-4 py-2 text-sm font-medium text-white rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-offset-2"
								>
									Save Threshold
								</button>
							</div>
						</form>
					</div>

					<div class="bg-white p-4 sm:p-6 rounded-lg shadow mt-6">
						<h2 class="text-lg font-medium text-gray-900 mb-4">Timezone Settings</h2>
						<p class="text-sm text-gray-600 mb-4">Configure the timezone for displaying timestamps throughout the application.</p>
						
						<form method="POST" action="?/updateTimezone" {@attach saveSettings} class="space-y-4">
							<input type="hidden" name="admin_id" value={data.adminId} />
							<div>
								<label for="timezone" class="block text-sm font-medium text-gray-700 mb-2">
									Timezone
								</label>
								<select
									id="timezone"
									name="timezone"
									bind:value={timezone}
									class="block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-offset-2 sm:text-sm"
								>
									<option value="America/New_York">Eastern Time (America/New_York)</option>
									<option value="America/Chicago">Central Time (America/Chicago)</option>
									<option value="America/Denver">Mountain Time (America/Denver)</option>
									<option value="America/Los_Angeles">Pacific Time (America/Los_Angeles)</option>
									<option value="America/Anchorage">Alaska Time (America/Anchorage)</option>
									<option value="Pacific/Honolulu">Hawaii Time (Pacific/Honolulu)</option>
									<option value="UTC">UTC (Universal Time)</option>
									<option value="Europe/London">London (Europe/London)</option>
									<option value="Europe/Paris">Paris (Europe/Paris)</option>
									<option value="Europe/Berlin">Berlin (Europe/Berlin)</option>
									<option value="Asia/Tokyo">Tokyo (Asia/Tokyo)</option>
									<option value="Australia/Sydney">Sydney (Australia/Sydney)</option>
								</select>
								<p class="mt-2 text-sm text-gray-500">
									All timestamps throughout the application will be displayed in the selected timezone.
								</p>
							</div>
							<div class="flex justify-end">
								<button
									type="submit"
									class="btn-primary px-4 py-2 text-sm font-medium text-white rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-offset-2"
								>
									Save Timezone
								</button>
							</div>
						</form>
					</div>
				{/if}

				<!-- Reset Settings Section -->
				{#if activeTab === 'reset'}
					<div class="bg-white p-4 sm:p-6 rounded-lg shadow">
						<h2 class="text-lg font-medium text-gray-900 mb-4">Reset Settings</h2>
						<p class="text-sm text-gray-600 mb-6">Reset various settings back to their default values.</p>
						
						<div class="space-y-6">
							<!-- Reset Theme Colors -->
							<div class="border border-gray-200 rounded-lg p-4">
								<h3 class="text-md font-medium text-gray-900 mb-2">Theme Colors</h3>
								<p class="text-sm text-gray-600 mb-4">Reset all theme colors to the default MakerPass color scheme.</p>
								<form method="POST" action="?/resetColors" {@attach enhance(({ cancel }) => {
									if (!confirm('Reset all colors to the default theme? Your member logo will stay in place.')) return cancel();
									return ({ update }) => update({ navigate: false });
								})}>
									<button class="caution">Reset Theme Colors</button>
								</form>
							</div>

							<!-- Reset Maintenance Settings -->
							<div class="border border-gray-200 rounded-lg p-4">
								<h3 class="text-md font-medium text-gray-900 mb-2">Maintenance Settings</h3>
								<p class="text-sm text-gray-600 mb-4">Reset maintenance threshold to default value (75%).</p>
								<form method="POST" action="?/updateMaintenanceThreshold" {@attach saveSettings} class="inline">
									<input type="hidden" name="admin_id" value={data.adminId} />
									<input type="hidden" name="maintenance_threshold" value="75" />
									<button
										type="submit"
										on:click={() => confirm('Reset maintenance threshold to 75%?')}
										class="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-md hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500"
									>
										Reset Maintenance Threshold
									</button>
								</form>
							</div>
						</div>
					</div>
				{/if}

				<!-- Stripe Integration Section -->
				{#if activeTab === 'stripe'}
					<div class="bg-white p-4 sm:p-6 rounded-lg shadow">
						<h2 class="text-lg font-medium text-gray-900 mb-4">Stripe Integration</h2>
						<p class="text-sm text-gray-600 mb-6">
							Stripe webhooks keep subscriptions up to date. Preview a one-time import below. Review matching emails and link existing members from their profiles.
						</p>
						
						<form method="POST" action="?/updateStripeSettings" {@attach saveSettings}>
							<input type="hidden" name="admin_id" value={data.adminId} />
							
							<div class="space-y-6">
								<!-- Enable/Disable Toggle -->
								<div>
									<div class="flex items-center">
										<input
											type="checkbox"
											id="stripe_enabled"
											name="stripe_enabled"
											checked={data.stripe_enabled}
											class="h-4 w-4 text-indigo-600 focus:ring-indigo-500 border-gray-300 rounded"
										/>
										<label for="stripe_enabled" class="ml-2 block text-sm font-medium text-gray-700">
											Enable Stripe Integration
										</label>
									</div>
									<p class="mt-1 text-sm text-gray-500">
										Show Stripe-related fields in user profiles and enable webhook processing
									</p>
								</div>

								<!-- Webhook URL Display -->
								<div>
									<label for="webhook_url" class="block text-sm font-medium text-gray-700 mb-2">Webhook URL</label>
									<div class="flex items-center space-x-2">
										<input
											type="text"
											id="webhook_url"
											value="{browser ? window.location.origin : ''}/webhooks/stripe"
											readonly
											class="flex-1 px-3 py-2 border border-gray-300 rounded-md shadow-sm bg-gray-50 text-sm text-gray-600"
										/>
										<button
											type="button"
											on:click={() => navigator.clipboard.writeText(`${window.location.origin}/webhooks/stripe`)}
											class="px-3 py-2 text-sm font-medium text-gray-600 bg-gray-100 border border-gray-300 rounded-md hover:bg-gray-200"
										>
											Copy
										</button>
									</div>
									<p class="mt-1 text-sm text-gray-500">
										Add this URL to your Stripe webhook endpoints. Select customer.deleted, customer.subscription.*, invoice.paid, invoice.payment_failed, checkout.session.completed, checkout.session.expired and charge.refunded.
									</p>
								</div>

								<!-- Webhook Secret -->
								<div>
									<label for="stripe_webhook_secret" class="block text-sm font-medium text-gray-700 mb-2">
										Webhook Signing Secret
									</label>
									<input
										type="password"
										id="stripe_webhook_secret"
										name="stripe_webhook_secret"
										autocomplete="new-password"
										class="block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 text-sm"
										placeholder={data.has_stripe_webhook_secret ? 'Saved · leave blank to keep' : 'whsec_...'}
									/>
									<p class="mt-1 text-sm text-gray-500">
										Get this from your Stripe webhook endpoint settings
									</p>
								</div>

								<!-- API Keys -->
								<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
									<div>
										<label for="stripe_public_key" class="block text-sm font-medium text-gray-700 mb-2">
											Publishable Key
										</label>
										<input
											type="text"
											id="stripe_public_key"
											name="stripe_public_key"
											value={data.stripe_public_key}
											class="block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 text-sm"
											placeholder="pk_..."
										/>
									</div>
									<div>
										<label for="stripe_secret_key" class="block text-sm font-medium text-gray-700 mb-2">
											Secret Key
										</label>
										<input
											type="password"
											id="stripe_secret_key"
											name="stripe_secret_key"
											autocomplete="new-password"
											class="block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 text-sm"
											placeholder={data.has_stripe_secret_key ? 'Saved · leave blank to keep' : 'sk_...'}
										/>
									</div>
								</div>

								<!-- Webhook Test -->
								<div class="bg-blue-50 border border-blue-200 rounded-md p-4">
									<div class="flex items-start">
										<svg class="mt-0.5 mr-3 h-5 w-5 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
											<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
										</svg>
										<div class="flex-1">
											<h4 class="text-sm font-medium text-blue-800">Testing Your Integration</h4>
											<p class="mt-1 text-sm text-blue-700">
												After saving your settings, you can test the webhook by creating a test subscription in Stripe. 
												The system will automatically create or update user accounts based on subscription events.
											</p>
										</div>
									</div>
								</div>
							</div>
							
							<div class="mt-6 flex justify-end">
								<div class="flex items-center space-x-3">
									<button
										type="submit"
										class="btn-primary px-4 py-2 text-sm font-medium text-white rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-offset-2"
									>
										Save Stripe Settings
									</button>
									<Button
										variant="primary"
										type="button"
										class="bg-purple-600 hover:bg-purple-700"
										title="Preview members from saved Stripe settings"
										on:click={() => { includeHistory = false; startStripeSync(); }}
									>
										Preview sync
									</Button>
								</div>
							</div>
						</form>
					</div>
				{/if}
			</div>
		</div>
	</div>

	<!-- Sync Members Progress Modal -->
	<Modal isOpen={showSyncModal} title="Sync Members from Stripe" size="large" on:close={() => { if (!syncInProgress) showSyncModal = false; }}>
		<div class="space-y-4">
			{#if syncInProgress}
				<div class="flex items-center space-x-3">
					<svg class="animate-spin h-5 w-5 text-gray-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
						<circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
						<path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
					</svg>
					<p class="text-sm text-gray-700">{syncMessage}</p>
				</div>
				<div class="w-full bg-gray-200 rounded h-2 overflow-hidden">
					<div class="h-2 bg-primary animate-pulse" style="width: 60%"></div>
				</div>
			{:else}
				{#if syncError}
					<p class="text-sm text-red-600">{syncError}</p>
				{:else}
					<p class="font-medium text-gray-900">{syncMessage}</p>
					{#if previewSync}
						<label class="flex items-start gap-2 text-sm mt-4">
							<input class="mt-0.5 rounded" type="checkbox" checked={includeHistory}
								on:change={event => { includeHistory = event.currentTarget.checked; startStripeSync(); }}/>
							Include new records for inactive and former subscribers
						</label>
					{/if}
					<p class="muted my-3">{includeHistory ? 'Imports all subscription statuses.' : 'Adds only active or trialing subscribers.'} Updates billing for linked members, including cancellations. No welcome emails, passwords or door assignments. Stripe stays unchanged.</p>
					{#if syncStats}
						<ul class="text-sm text-gray-700 list-disc pl-5 space-y-1">
							<li>Subscriptions checked: {syncStats.processed}</li>
							<li class="font-semibold">New members: {syncStats.created} ({syncStats.inactive} inactive)</li>
							<li>Billing updates: {syncStats.updated}</li>
							{#if syncStats.excluded}<li>Inactive customers excluded: {syncStats.excluded}</li>{/if}
							<li>Unchanged: {syncStats.unchanged}</li>
							<li>Skipped: {syncStats.skipped}</li>
							<li>Conflicts: {syncStats.conflicts}</li>
							{#if syncStats.conflicts}
								<li>Review these customers in Members before linking.
									<ul class="mt-2 max-h-40 overflow-auto">
										{#each syncStats.review as item}
											<li class="break-all">{item.email} · <code>{item.id}</code></li>
										{/each}
									</ul></li>
							{/if}
						</ul>
					{/if}
				{/if}
			{/if}
		</div>

		<div slot="footer" class="flex justify-end space-x-3">
			<Button variant="secondary" on:click={() => { if (!syncInProgress) showSyncModal = false; }} disabled={syncInProgress}>Close</Button>
			{#if syncStats && previewSync}
				<Button variant="primary" on:click={() => startStripeSync(false)} disabled={syncInProgress || !(syncStats.created || syncStats.updated)}>Apply sync</Button>
			{:else if syncStats}
				<Button variant="primary" on:click={() => window.location.href = '/users'}>View Members</Button>
			{/if}
		</div>
	</Modal>
</div>