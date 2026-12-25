<script>
	import { getContext, onDestroy } from 'svelte';
	import { enhance } from '$app/forms';
	import HeaderLogo from './HeaderLogo.svelte';

	export let data;
	const previewColors = getContext('previewColors');
	const fields = [
		['navigation_color', 'Navigation background'],
		['link_color', 'Navigation links'],
		['primary_color', 'Primary buttons'],
		['logo_color', 'MakerPass card'],
		['logo_font_color', 'MakerPass text']
	];
	let input, preview, problem;
	let remove = false;
	let saving = false;
	$: colors = { ...data.colors };
	$: if (Object.values(colors).every(value => /^#[0-9a-f]{6}$/i.test(value))) previewColors({ ...colors });
	$: src = remove ? null : preview || data.memberLogo;

	function clearPreview() {
		if (preview) URL.revokeObjectURL(preview);
		preview = null;
		problem = '';
	}
	onDestroy(() => {
		clearPreview();
		previewColors(null);
	});

	function chooseLogo() {
		clearPreview();
		const file = input.files[0];
		if (!file) return;
		remove = false;
		if (file.size > 2 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
			input.value = '';
			problem = 'Choose a PNG, JPEG or WebP file up to 2 MB.';
			return;
		}
		preview = URL.createObjectURL(file);
	}

	function submit() {
		saving = true;
		return async ({ result, update }) => {
			if (result.type === 'success') {
				clearPreview();
				remove = false;
			}
			await update({ navigate: false });
			saving = false;
		};
	}
</script>

<form class="panel stack" method="POST" action="?/saveTheme" enctype="multipart/form-data" {@attach enhance(submit)}>
	<div class="row">
		<h2 class="subheading">Member logo</h2>
		<a class="textlink" href="/community" target="_blank" rel="noreferrer">Open member site ↗</a>
	</div>
	<p class="muted">Your logo appears on member pages, including sign-in, events, tickets and machine job logs. Staff keep the MakerPass logo.</p>
	<div class="nav-bg flex items-center justify-between gap-4 rounded-lg h-16 px-4 shadow-sm" aria-label="Member header preview">
		<HeaderLogo {src}/>
		<div class="hidden md:flex gap-5 text-link text-sm font-medium" aria-hidden="true">
			<span class="py-2 px-1 border-b-2 border-current">Events</span>
			<span class="py-2 px-1 opacity-80">My account</span>
		</div>
	</div>
	<div class="row">
		<div class="min-w-0">
			<label class="field" for="member-logo">Upload logo</label>
			<input type="file" id="member-logo" name="logo" bind:this={input} accept="image/png,image/jpeg,image/webp"
				class="text-sm text-gray-600 mt-2 max-w-full file:rounded-lg file:border file:border-gray-300 file:bg-white file:py-2 file:px-3 file:mr-2 file:font-semibold file:cursor-pointer"
				aria-describedby="logo-help" on:change={chooseLogo}/>
			<p id="logo-help" class="muted mt-2">PNG, JPEG or WebP up to 2 MB. A wide, transparent logo works best.</p>
		</div>
		{#if preview}
			<button type="button" class="secondary" on:click={() => { input.value = ''; clearPreview(); }}>Discard upload</button>
		{:else if data.memberLogo}
			<button type="button" class="secondary" on:click={() => remove = !remove}>{remove ? 'Undo removal' : 'Remove logo'}</button>
		{/if}
	</div>
	{#if remove}<input type="hidden" name="remove_logo" value="yes"/>{/if}
	{#if problem}<div class="problem" role="alert">{problem} <button type="button" class="textlink" on:click={clearPreview}>Dismiss</button></div>{/if}
	<div class="border-t pt-5">
		<h2 class="subheading">Theme colors</h2>
		<p class="muted mt-1">Navigation and button colors apply to both sites. MakerPass colors leave uploaded images unchanged.</p>
	</div>
	<div class="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
		{#each fields as [key, label]}
			<div>
				<label for={key} class="field">{label}</label>
				<div class="flex gap-2 mt-1">
					<input type="color" aria-label={label + ' picker'} bind:value={colors[key]}
						class="w-11 h-10 p-0.5 border rounded-lg border-gray-300 bg-white cursor-pointer"/>
					<input id={key} name={key} bind:value={colors[key]} required pattern={'#[a-fA-F0-9]{6}'}
						class="min-w-0 w-28 h-10 rounded-lg border-gray-300 text-sm font-mono"/>
				</div>
			</div>
		{/each}
	</div>
	<div class="row pt-4 border-t">
		<span class="muted">Preview changes above before saving.</span>
		<button class="action" disabled={saving || !!problem}>{saving ? 'Saving…' : 'Save theme'}</button>
	</div>
</form>
