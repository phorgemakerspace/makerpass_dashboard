<script>
	import { price } from '$lib/event-format.js';
	import EventSummary from '$lib/components/EventSummary.svelte';
	export let data;
	let filter = '';
	$: shown = data.events.filter(event => !filter || event.kind === filter);
</script>
<svelte:head><title>Events &amp; classes | MakerPass</title></svelte:head>
<div class="workspace max-w-5xl">
	<div class="row">
		<h1 class="heading">Events &amp; classes</h1>
		<a class="secondary gap-2" href="/community/tickets">
			<svg aria-hidden="true" class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
				<path d="M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4zM15 5v2m0 4v2m0 4v2"/>
			</svg>
			My tickets
		</a>
	</div>
	<div class="flex flex-wrap gap-2" role="group" aria-label="Filter by format">
		{#each [['','All'],['Event','Events'],['Class','Classes'],['Workshop','Workshops']] as [kind,label]}
			<button aria-pressed={filter === kind} class={filter === kind ? 'action' : 'secondary'} on:click={() => filter = kind}>{label}</button>
		{/each}
	</div>
	<div class="stack">
		{#each shown as event (event.id)}
			<a class="panel flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-[var(--primary-color)]" href="/community/{event.id}">
				<EventSummary {event} timezone={data.timezone}>
					{#if event.booking}<span class="tag" class:good={event.booking === 'Registered' || event.booking === 'Attended'}>{event.booking}</span>{/if}
				</EventSummary>
				<div class="flex sm:flex-col items-center justify-between sm:items-end gap-2 shrink-0 border-t pt-3 sm:border-0 sm:pt-0">
					<p class="font-semibold">{price(event.price)}</p>
					{#if !event.booking}
						<span class="muted">{event.available ? event.available + (event.available === 1 ? ' seat left' : ' seats left') : 'Full'}</span>
					{/if}
					<span class="textlink">View details →</span>
				</div>
			</a>
		{:else}
			<div class="panel stack items-start">
				{#if data.events.length}
					<p>No upcoming dates for this format.</p>
					<button class="secondary" on:click={() => filter = ''}>Show all dates</button>
				{:else}
					<h2 class="subheading">No upcoming events</h2>
					<p class="muted">You can opt in to news about events and classes in your account.</p>
					<a class="secondary" href="/account#notifications">Manage email notifications</a>
				{/if}
			</div>
		{/each}
	</div>
</div>
