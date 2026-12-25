<script>
	import { enhance } from '$app/forms';
	import EventForm from '$lib/components/EventForm.svelte';
	import VolunteerLinks from '$lib/components/VolunteerLinks.svelte';
	import Scanner from '$lib/components/Scanner.svelte';
	import { when, price, remaining } from '$lib/event-format.js';
	import { downloadCsv } from '$lib/csv.js';
	export let data;
	export let form;
	let query = '', member = '', showVoids = false;
	$: event = data.event;
	$: roster = data.tickets.filter(ticket => (showVoids || ['issued','reserved'].includes(ticket.status)) &&
		(ticket.name + ' ' + ticket.email).toLowerCase().includes(query.trim().toLowerCase()));
	function exportRoster() {
		downloadCsv('roster-' + event.id + '.csv', [
			['Name','Email','Member ID','Ticket','Price USD','Checked in UTC','Source'],
			...data.tickets.map(t => [t.name,t.email,t.member_id,t.status,(t.price/100).toFixed(2),t.checked_in_at,t.source])
		]);
	}
</script>
<svelte:head><title>{event.title} | MakerPass</title></svelte:head>
<div class="workspace">
	<a href="/events" class="muted">← Events &amp; classes</a>
	<div class="row">
		<div class="min-w-0">
			<span class="tag" class:good={event.status === 'published'}>{event.status}</span>
			<h1 class="heading mt-2">{event.title}</h1>
			<p class="muted mt-2">{when(event.starts_at, data.timezone)} · {event.location} · {price(event.price)}</p>
		</div>
		{#if event.status !== 'canceled'}
			<form method="POST" action="?/status" {@attach enhance()} class="flex flex-wrap gap-2">
				{#if event.status === 'published'}
					<button class="secondary" name="status" value="closed">Close registration</button>
				{:else}
					<button class="action" name="status" value="published">{event.status === 'draft' ? 'Publish event' : 'Reopen registration'}</button>
				{/if}
			</form>
		{/if}
	</div>
	{#if event.status !== 'canceled'}
		<details class="panel">
			<summary>Edit event details</summary>
			<EventForm {event} timezone={data.timezone} />
			<form class="mt-4 pt-4 border-t" method="POST" action="?/status" on:submit={e => !confirm('Cancel this event and void all free tickets? Notify attendees separately.') && e.preventDefault()}>
				<button class="caution" name="status" value="canceled">Cancel event</button>
			</form>
		</details>
	{/if}
	{#if event.status === 'published'}
		<div class="muted break-all">Registration page · <a class="textlink" href={data.publicUrl}>{data.publicUrl}</a></div>
	{/if}
	<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
		{#each [['Issued',event.booked + ' / ' + event.capacity],['Payment pending',event.reserved],['Checked in',event.attended],['Ticket sales',event.revenue ? price(event.revenue) : '$0.00']] as metric}
			<div class="panel"><div class="eyebrow">{metric[0]}</div><div class="text-2xl font-semibold mt-2">{metric[1]}</div></div>
		{/each}
	</div>
	<div aria-live="polite" class="sticky top-2 z-10">
		{#if form?.error}<p class="problem">{form.error}</p>{/if}
		{#if form?.message}<p class="notice">{form.message} {#if form.code}<a class="textlink" href="/pass/{form.code}" target="_blank">View or print ticket</a>{/if}</p>{/if}
	</div>
	<div class="grid lg:grid-cols-3 gap-6 items-start">
		<aside class="stack">
			{#if ['published','closed'].includes(event.status)}
				<div class="panel stack"><h2 class="subheading">Check-in</h2><Scanner /></div>
				{#if data.canInvite}<VolunteerLinks {data} scanner={form?.scanner}/>{/if}
				<section class="panel stack">
					<h2 class="subheading">Issue a ticket</h2>
					{#if remaining(event) > 0}
						<form action="?/issue" method="POST" {@attach enhance()} class="stack">
							<label class="field">Member
								<select name="member" bind:value={member}>
									<option value="">Guest</option>
									{#each data.members as person}<option value={person.id}>{person.name} · {person.email}</option>{/each}
								</select>
							</label>
							{#if !member}
								<label class="field">Guest name<input name="name" required maxlength="120"/></label>
								<label class="field">Guest email<input name="email" type="email" required /></label>
							{/if}
							{#if event.price}<p class="muted">Staff-issued tickets are complimentary. Use the registration page for paid seats.</p>{/if}
							<button class="action">{event.price ? 'Issue complimentary ticket' : 'Issue ticket'}</button>
						</form>
					{:else}<p class="muted">All seats are taken.</p>{/if}
				</section>
			{:else}
				<div class="panel muted">{event.status === 'draft' ? 'Publish to enable registration and check-in.' : 'This event was canceled.'}</div>
			{/if}
		</aside>
		<section class="lg:col-span-2 panel stack">
			<div class="row">
				<h2 class="subheading">Attendees</h2>
				<button class="secondary" on:click={exportRoster}>Export roster CSV</button>
			</div>
			<input class="input" type="search" placeholder="Find an attendee by name or email" aria-label="Search roster" bind:value={query} />
			<label class="muted"><input class="mr-2" type="checkbox" bind:checked={showVoids} />Include voided and refunded tickets</label>
			{#each roster as ticket (ticket.id)}
				<div class="row pt-4 border-t">
					<div class="min-w-0">
						{#if ticket.member_id}<a href="/users/{ticket.member_id}" class="font-semibold underline">{ticket.name}</a>{:else}<strong>{ticket.name}</strong>{/if}
						<p class="muted break-all">{ticket.email}</p>
						<p class="text-xs mt-1 text-gray-600 capitalize">{ticket.status} · {price(ticket.price)}</p>
						{#if ticket.checked_in_at}<p class="text-xs text-green-800">Checked in · {when(ticket.checked_in_at, data.timezone)}</p>{/if}
					</div>
					<div class="flex gap-3 flex-wrap items-center">
						{#if ticket.refunding}
							<span class="tag">Refund pending</span>
							<form method="POST" action="?/checkRefund" {@attach enhance()}>
								<button class="secondary" name="code" value={ticket.code}>Check refund</button>
							</form>
						{:else if ticket.status === 'issued'}
							<a class="textlink" target="_blank" href="/pass/{ticket.code}">Pass</a>
							{#if data.mailReady}<form method="POST" action="?/send" {@attach enhance()}>
								<button class="textlink" name="code" value={ticket.code}>Email ticket</button>
							</form>{/if}
							<form method="POST" action="?/scan" {@attach enhance()}>
								{#if ticket.checked_in_at}<input type="hidden" name="undo" value="yes"/>{/if}
								<button class={ticket.checked_in_at ? 'secondary' : 'action'} name="code" value={ticket.code}>{ticket.checked_in_at ? 'Undo' : 'Check in'}</button>
							</form>
							{#if !ticket.checked_in_at}
								<form method="POST" action={ticket.price ? '?/refund' : '?/void'}
									on:submit={e => !confirm(ticket.price ? 'Refund ' + price(ticket.price) + ' to ' + ticket.name + ' and cancel the ticket?' : 'Void this ticket?') && e.preventDefault()}>
									<input type="hidden" name="confirm" value="yes"/>
									<button class="caution" name="code" value={ticket.code}>{ticket.price ? 'Refund' : 'Void'}</button>
								</form>
							{/if}
						{:else if ticket.status === 'reserved'}
							<form method="POST" action="?/reconcile" {@attach enhance()}><button name="code" value={ticket.code} class="secondary">Check payment</button></form>
						{/if}
					</div>
				</div>
			{:else}
				<div class="text-center py-10 muted">No matching registrations.</div>
			{/each}
		</section>
	</div>
</div>
