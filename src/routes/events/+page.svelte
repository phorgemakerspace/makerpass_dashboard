<script>
	import EventForm from '$lib/components/EventForm.svelte';
	import { price, when, remaining } from '$lib/event-format.js';
	export let data;
	export let form;
	let tab = 'Upcoming';
	let query = '';
	let creating = !!form?.error;

	function group(event, now) {
		if (event.status === 'canceled') return 'Canceled';
		if (event.status === 'draft') return 'Drafts';
		return event.ends_at <= now ? 'Past' : 'Upcoming';
	}
	$: list = data.events.filter(e => group(e, data.now) === tab &&
		[e.title, e.location, e.instructor, e.kind].some(v => v.toLowerCase().includes(query.trim().toLowerCase())));
	$: history = data.events.filter(e => group(e, data.now) === 'Past').sort((a,b) => b.attended - a.attended || b.booked - a.booked);
	$: total = history.reduce((n, e) => n + e.attended, 0);
	$: booked = history.reduce((n, e) => n + e.booked, 0);
</script>

<svelte:head><title>Events &amp; classes | MakerPass</title></svelte:head>
<div class="workspace">
	<div class="row">
		<h1 class="heading">Events &amp; classes</h1>
		<div class="flex gap-3"><a class="secondary" href="/community">Public calendar ↗</a>
			<button class="action" on:click={() => creating = !creating}>{creating ? 'Close' : '+ New event'}</button>
		</div>
	</div>
	{#if creating}
		<section class="panel">
			<h2 class="subheading">New event</h2>
			{#if form?.error}<p class="problem">{form.error}</p>{/if}
			<EventForm timezone={data.timezone}/>
		</section>
	{/if}

	<div class="grid lg:grid-cols-3 gap-6">
		<div class="lg:col-span-2 stack">
			<div class="flex flex-wrap gap-2">
				{#each ['Upcoming','Drafts','Past','Canceled'] as groupName}
					<button class="px-3 py-2 text-sm rounded-full font-medium {tab === groupName ? 'text-white bg-gray-900' : 'bg-white text-gray-700 border'}"
						aria-pressed={tab === groupName} on:click={() => tab = groupName}>{groupName} · {data.events.filter(e => group(e, data.now) === groupName).length}</button>
				{/each}
			</div>
			<div class="bg-white rounded-xl border shadow-sm">
				<div class="px-4 py-3"><input type="search" class="input" placeholder="Search title, instructor, format or location" aria-label="Search events" bind:value={query} /></div>
				{#each list as event}
					<a class="flex items-center gap-4 px-4 py-5 border-t hover:bg-stone-50" href="/events/{event.id}">
						<div class="rounded-lg bg-orange-50 text-orange-900 text-center py-2 w-14 flex-none">
							<div class="uppercase font-semibold text-xs">{when(event.starts_at,data.timezone,{month:'short'})}</div>
							<div class="text-xl font-bold">{when(event.starts_at,data.timezone,{day:'numeric'})}</div>
						</div>
						<div class="flex-1 min-w-0">
							<div class="text-xs text-gray-500 mb-1">{event.kind} · {event.status} · {price(event.price)}</div>
							<h2 class="font-semibold break-words">{event.title}</h2>
							<div class="muted break-words">{when(event.starts_at,data.timezone)} · {event.location}</div>
							<div class="mt-2 text-xs text-gray-600">{event.booked} of {event.capacity} issued · {event.attended} attended {remaining(event) === 0 ? '· Full' : ''}</div>
						</div>
						<span aria-hidden="true">→</span>
					</a>
				{:else}
					<div class="border-t px-5 py-12 text-center muted">{query ? 'No matching events.' : 'No events in this view.'}</div>
				{/each}
			</div>
		</div>
		<aside class="stack">
			<div class="panel stack">
				<h2 class="subheading">Past attendance</h2>
				<div class="grid grid-cols-2 gap-4">
					<div><div class="heading">{total}</div><div class="muted">Check-ins</div></div>
					<div><div class="heading">{booked ? Math.round(total / booked * 100) + '%' : '—'}</div><div class="muted">Show rate</div></div>
				</div>
				<h3 class="eyebrow pt-3 border-t">Most attended</h3>
				{#each history.slice(0, 8) as event}
					<a href="/events/{event.id}">
						<div class="row text-sm font-semibold"><span class="truncate">{event.title}</span>{event.attended}</div>
						<div class="mt-2 h-2 bg-gray-100 rounded"><div class="h-full rounded bg-orange-600" style:width={100 * event.attended / (history[0].attended || 1) + '%'}></div></div>
						<p class="text-xs text-gray-500 mt-1">{event.booked} registered · {event.booked - event.attended} absent</p>
					</a>
				{:else}<p class="muted">Finished events appear here, ranked by check-ins.</p>{/each}
			</div>
		</aside>
	</div>
</div>
