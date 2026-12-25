<script>
	import EventSummary from '$lib/components/EventSummary.svelte';
	import { price } from '$lib/event-format.js';
	export let data;
	export let form;
	let history = false;
	$: tickets = history ? data.history : data.upcoming;
</script>

<svelte:head><title>My tickets | MakerPass</title><meta name="robots" content="noindex"/></svelte:head>
<div class="workspace max-w-5xl">
	<div class="row">
		<h1 class="heading">My tickets</h1>
		<a class="secondary" href="/community">Browse events</a>
	</div>
	{#if form?.error}<p role="alert" class="problem">{form.error}</p>{/if}
	{#if form?.message}<p role="status" class="notice">{form.message}</p>{/if}
	{#if !data.signedIn}
		<div class="panel stack items-start">
			<p>Sign in with the email you used to register to see your tickets and attendance history.</p>
			<a class="action" href="/account?event=tickets">Sign in to view tickets</a>
		</div>
	{:else}
		<div class="flex gap-2 flex-wrap">
			<button aria-pressed={!history} class={!history ? 'action' : 'secondary'} on:click={() => history = false}>Upcoming ({data.upcoming.length})</button>
			<button aria-pressed={history} class={history ? 'action' : 'secondary'} on:click={() => history = true}>History ({data.history.length})</button>
		</div>
		<div class="stack">
			{#each tickets as ticket (ticket.id)}
				<article class="panel flex flex-col sm:flex-row sm:items-center justify-between gap-4">
					<EventSummary event={ticket} timezone={data.timezone}>
						<span class="tag" class:good={ticket.status === 'Attended' || ticket.status === 'Registered'}>{ticket.status}</span>
					</EventSummary>
					<div class="flex flex-wrap sm:flex-col sm:items-end items-center gap-3 shrink-0">
						{#if ticket.code}
							<a class="action" href="/pass/{ticket.code}">View pass</a>
						{:else if ticket.resume}
							<form action="?/resume" method="POST"><button name="id" value={ticket.id} class="action">Resume checkout · {price(ticket.price)}</button></form>
						{/if}
						<a class="textlink" href="/community/{ticket.event_id}">Event details</a>
						{#if ticket.cancelable}
							<form action="?/cancel" method="POST" on:submit={e => !confirm('Release your seat for ' + ticket.title + '?') && e.preventDefault()}>
								<button class="textlink text-red-800" name="id" value={ticket.id}>Cancel registration</button>
							</form>
						{/if}
					</div>
				</article>
			{:else}
				<section class="panel stack items-start">
					<h2 class="subheading">{history ? 'No past registrations' : 'No upcoming tickets'}</h2>
					{#if history}
						<p class="muted">Past events and refunded tickets will appear here.</p>
					{:else}
						<p class="muted">When you register for an event or class, you’ll find your pass here.</p>
						<a class="action" href="/community">Find an event</a>
					{/if}
				</section>
			{/each}
		</div>
	{/if}
</div>
