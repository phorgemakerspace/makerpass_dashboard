<script>
	import { enhance } from '$app/forms';
	import { when } from '$lib/event-format.js';
	export let data;
	export let scanner;
	let busy = false, copied = false, linkField;
	$: current = data.scanners.find(item => item.id === scanner?.id);
	async function copy() {
		try {
			await navigator.clipboard.writeText(scanner.link);
			copied = true;
		} catch {
			linkField.focus();
			linkField.select();
		}
	}
	function submit({ formData, cancel }) {
		if (formData.has('scanner') && !confirm('Revoke this scanner link?')) {
			cancel();
			return;
		}
		busy = true;
		copied = false;
		return async ({ update }) => {
			try { await update(); } finally { busy = false; }
		};
	}
</script>

<section class="panel stack">
	<h2 class="subheading">Volunteer check-in</h2>
	<p class="muted">Create a private scanner link for each volunteer. Anyone with the link can check in tickets for this event until it ends. No staff login required.</p>
	<form method="POST" action="?/invite" {@attach enhance(submit)} class="stack">
		<label class="field">Volunteer or station
			<input name="label" placeholder="e.g. Front entrance" maxlength="60" required />
		</label>
		<button class="secondary" disabled={busy}>Create scanner link</button>
	</form>
	{#if current}
		<div class="rounded-lg border p-3 stack">
			<strong class="break-words">{current.label}</strong>
			<p class="muted">Have the volunteer scan this QR with their phone or send them the link privately. Save it now. You can only view it once.</p>
			<img class="w-full max-w-52 mx-auto" src={scanner.qr} alt="Private volunteer scanner link"/>
			{#if /^http:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(scanner.link)}
				<p class="muted">Local demo links only work on this computer. Use HTTPS on a shared site for phones.</p>
			{/if}
			<input class="input" aria-label="Private scanner link" bind:this={linkField} readonly value={scanner.link} on:focus={e => e.currentTarget.select()}/>
			<button class="action" on:click={copy}>{copied ? 'Copied' : 'Copy link'}</button>
			<a class="secondary" href={scanner.link} target="_blank" rel="noreferrer" data-sveltekit-reload>Open scanner ↗</a>
		</div>
	{/if}
	{#each data.scanners as item (item.id)}
		<div class="border-t pt-3 flex gap-2 items-center justify-between">
			<div class="min-w-0">
				<p class="font-medium break-words">{item.label}</p>
				<p class="muted">#{item.id} · Expires {when(item.expires_at < data.event.ends_at ? item.expires_at : data.event.ends_at, data.timezone)}</p>
			</div>
			<form method="POST" action="?/revoke" {@attach enhance(submit)}>
				<button class="caution" name="scanner" value={item.id} disabled={busy}>Revoke</button>
			</form>
		</div>
	{/each}
</section>
