<script>
	import { when } from '$lib/event-format.js';
	export let data;
</script>
<svelte:head><title>Event pass | MakerPass</title><meta name="robots" content="noindex"/></svelte:head>
<div class="panel max-w-md mx-auto text-center stack">
	<div class="row">
		{#if data.memberLogo}
			<div class="nav-bg rounded px-2 py-1 hidden print:block" style="print-color-adjust:exact">
				<img src={data.memberLogo} alt="Member portal" class="max-w-40 max-h-10"/>
			</div>
			<strong class="print:hidden">Event pass</strong>
		{:else}
			<strong>MakerPass</strong>
		{/if}
		<span class="tag good">{data.checked ? 'Checked in' : 'Admit one'}</span>
	</div>
	<h1 class="text-2xl font-bold break-words">{data.event.title}</h1>
	<p class="muted">{when(data.event.starts_at,data.timezone)}<br/>{data.event.location}</p>
	<div class="border-t-2 border-dashed pt-5">
		<strong class="break-words">{data.name}</strong>
		<img src={data.qr} alt="Ticket QR code" width="260" height="260" class="mx-auto"/>
		<code class="text-xs break-all">{data.code}</code>
	</div>
	<button class="secondary print:hidden" on:click={() => window.print()}>Print or save as PDF</button>
	<a class="textlink print:hidden" href="/community/tickets">My tickets</a>
</div>
