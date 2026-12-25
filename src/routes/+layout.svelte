<script>
	import '../app.css';
	import { setContext } from 'svelte';
	import { page } from '$app/state';
	import { afterNavigate, goto } from '$app/navigation';
	import { publicPages } from '$lib/public.js';
	import HeaderLogo from '$lib/components/HeaderLogo.svelte';

	let { data, children } = $props();

	const staffLinks = [
		['/', 'Dashboard'], ['/users', 'Members'], ['/events', 'Events'], ['/training','Learning'],
		['/resources', 'Resources'], ['/maintenance', 'Maintenance'], ['/logs', 'Access Logs'], ['/settings', 'Settings']
	];
	const memberLinks = [['/community', 'Events'], ['/learning', 'Learning'], ['/community/tickets','My tickets'], ['/account', 'My account']];
	let mobileMenuOpen = $state(false);
	let preview = $state(null);
	setContext('previewColors', colors => preview = colors);
	afterNavigate(() => mobileMenuOpen = false);

	let member = $derived(publicPages.has(page.route.id));
	let navigation = $derived(member ? memberLinks : staffLinks);
	let colors = $derived(preview || data.colors);
	let path = $derived(page.url.pathname);
	let active = $derived(path === '/community/tickets' || path.startsWith('/pass/') ? '/community/tickets' : navigation.find(([href]) => path === href || path.startsWith(href + '/'))?.[0]);

	async function logout() {
		const response = await fetch('/logout', { method: 'POST' });
		if (response.ok) goto('/login');
	}
</script>

{#if !data.colors}
	{@render children()}
{:else}
	<div class="min-h-screen bg-gray-50"
		style:--primary-color={colors.primary_color}
		style:--navigation-color={colors.navigation_color}
		style:--link-color={colors.link_color}
		style:--logo-color={colors.logo_color}
		style:--logo-font-color={colors.logo_font_color}>
		{#if page.route.id === '/check-in'}
			<header class="nav-bg text-link">
				<div class="mx-auto max-w-lg px-4 h-14 flex items-center justify-between gap-2">
					<HeaderLogo src={data.memberLogo} />
					<span class="text-sm font-semibold">Check-in</span>
				</div>
			</header>
		{:else}
		<nav class="shadow nav-bg print:hidden" aria-label={member ? 'Member navigation' : 'Dashboard navigation'}>
			<div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
				<div class="flex justify-between items-center h-16">
					<a href={member ? '/community' : '/'} aria-label={member ? 'Community home' : 'Dashboard home'}>
						<HeaderLogo src={member ? data.memberLogo : null}/>
					</a>
					<div class="hidden gap-4 {member ? 'md:flex' : 'xl:flex'}">
						{#each navigation as [href, label]}
							<a {href} aria-current={active === href ? 'page' : undefined}
								class="border-transparent text-link opacity-80 hover:opacity-100 py-2 px-1 border-b-2 font-medium text-sm"
								class:primary-active={active === href}>{label}</a>
						{/each}
					</div>
					{#if !member}
						<button onclick={logout} class="hidden xl:block text-link opacity-80 hover:opacity-100 px-3 py-2 text-sm font-medium">Logout</button>
					{/if}
					<button type="button" aria-label="Menu" aria-expanded={mobileMenuOpen}
						class="{member ? 'md:hidden' : 'xl:hidden'} text-link opacity-80 hover:opacity-100 p-2"
						onclick={() => mobileMenuOpen = !mobileMenuOpen}>
						<svg class="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
								d={mobileMenuOpen ? 'M6 18L18 6M6 6l12 12' : 'M4 6h16M4 12h16M4 18h16'} />
						</svg>
					</button>
				</div>
				{#if mobileMenuOpen}
					<div class="{member ? 'md:hidden' : 'xl:hidden'} px-2 pt-2 pb-3 space-y-1 border-t border-current text-link">
						{#each navigation as [href, label]}
							<a {href} class="block px-3 py-2 rounded-md font-medium hover:bg-white/10"
								aria-current={active === href ? 'page' : undefined} class:mobile-active={active === href}
								onclick={() => mobileMenuOpen = false}>{label}</a>
						{/each}
						{#if !member}
							<button onclick={logout} class="w-full text-left px-3 py-2 rounded-md font-medium hover:bg-white/10">Logout</button>
						{/if}
					</div>
				{/if}
			</div>
		</nav>
		{/if}
		<main class="max-w-7xl mx-auto py-6 sm:px-6 lg:px-8" class:member>
			{@render children()}
		</main>
	</div>
{/if}

<style>
	@media (max-width: 639px) {
		main.member { padding-inline: 1rem; }
		main.member :global(.workspace) { padding-inline: 0; }
	}
	.primary-active { opacity: 1; border-color: var(--link-color); }
	.mobile-active { background-color: rgb(255 255 255 / 10%); text-decoration: underline; text-underline-offset: 4px; }
</style>
