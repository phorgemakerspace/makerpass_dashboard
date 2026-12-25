<script>
	import { when, price } from '$lib/event-format.js';
	export let data;
	export let form;
	$: event = data.event;
</script>
<svelte:head><title>{event.title} | MakerPass</title></svelte:head>
<div class="workspace">
	<a href="/community" class="textlink">← Calendar</a>
	<div class="grid md:grid-cols-3 gap-5 items-start">
		<section class="md:col-span-2 stack panel">
			<span class="eyebrow">{event.kind}</span><h1 class="heading">{event.title}</h1>
			<div class="muted">{when(event.starts_at,data.timezone)} – {when(event.ends_at,data.timezone)}</div>
			<p class="font-medium">{event.location}</p>
			{#if event.instructor}<p>Led by {event.instructor}</p>{/if}
			<p class="pt-3 border-t whitespace-pre-wrap break-words">{event.description}</p>
		</section>
		<aside class="panel stack">
			<div class="row"><span class="subheading">{price(event.price)}</span>{event.available} seats left</div>
			{#if form?.error}<p class="problem">{form.error}</p>{/if}
			{#if data.processing}
				<p class="muted">Waiting for payment confirmation. Refresh this page in a moment.</p>
			{:else if data.ticket}
				<a class="action" href={data.ticket.status === 'issued' ? '/pass/' + data.ticket.code : '/community/tickets'}>{data.ticket.status === 'issued' ? 'View my ticket' : 'Resume checkout'}</a>
			{:else if !data.open || !event.available}
				<p class="muted">{event.status === 'canceled' ? 'Canceled' : 'Registration closed'}</p>
			{:else if !data.email && data.mail}
				<a class="action" href="/account?event={event.id}">Sign in to register</a>
				<p class="muted">Members and guests can sign in with an email code.</p>
			{:else}
				<form class="stack" method="POST" action="?/register">
					{#if data.name}<strong>{data.name}</strong>{:else}<label class="field">Attendee name<input name="name" required maxlength="120"/></label>{/if}
					{#if data.email}<p class="muted break-all">{data.email}</p>
					{:else}
						<label class="field">Email<input required type="email" name="email" /></label>
						<p class="muted">Save or print the pass after registering. Automatic email is off.</p>
					{/if}
					<input type="hidden" name="price" value={event.price}/>
					<button class="action">{event.price ? 'Continue to Stripe' : 'Register for free'}</button>
				</form>
			{/if}
		</aside>
	</div>
</div>
