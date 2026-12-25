<script>
	import { when, price } from '$lib/event-format.js';
	export let data;
	let filter = '';
</script>
<svelte:head><title>Community calendar | MakerPass</title></svelte:head>
<div class="workspace">
	<div class="row">
		<h1 class="heading">Events &amp; classes</h1>
		<select class="rounded-lg border-gray-300 text-sm" bind:value={filter} aria-label="Filter by format">
			<option value="">All formats</option><option>Event</option><option>Class</option><option>Workshop</option>
		</select>
	</div>
	<div class="grid sm:grid-cols-2 gap-5">
		{#each data.events.filter(e => !filter || e.kind === filter) as event}
			<a class="panel stack hover:border-[var(--primary-color)]" href="/community/{event.id}">
				<div class="row"><span class="eyebrow">{event.kind}</span><span class="tag">{price(event.price)}</span></div>
				<h2 class="text-xl font-bold break-words">{event.title}</h2>
				<div class="muted">{when(event.starts_at,data.timezone)}<br/>{event.location}</div>
				<div class="row mt-auto pt-3 border-t"><span class="muted">{event.available ? event.available + ' seats left' : 'Full'}</span><span class="textlink">View details →</span></div>
			</a>
		{:else}
			<p class="panel muted sm:col-span-2">No upcoming dates in this view. <a class="textlink" href="/account#notifications">Manage email notifications</a>.</p>
		{/each}
	</div>
</div>
