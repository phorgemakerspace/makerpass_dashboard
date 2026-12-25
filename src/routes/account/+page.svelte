<script>
	import PasswordFields from '$lib/components/PasswordFields.svelte';
	import AccountOnboarding from '$lib/components/AccountOnboarding.svelte';
	import { enhance } from '$app/forms';
	import { when } from '$lib/event-format.js';
	export let data;
	export let form;
	let manual = false;
	let useCode = data.codeMode;
</script>
<svelte:head><title>My account | MakerPass</title></svelte:head>
<div class="workspace">
	{#if form?.error}<p role="alert" class="problem">{form.error}</p>{/if}
	{#if form?.message}<p role="status" class="notice">{form.message}</p>{/if}
	{#if !data.email}
		<section class="panel stack max-w-md mx-auto">
			<h1 class="heading">Sign in</h1>
			<p class="muted">{data.display ? 'Signing in will automatically unlock the door or start your session if you have access and the code is still valid. Otherwise, scan the display again.' : 'Use the email on your membership or ticket. Guests are welcome.'}</p>
			{#if !useCode && !form?.email}
				<form class="stack" action="?/login" method="POST" use:enhance>
					<input type="hidden" name="display" value={data.display || ''}/>
					<input type="hidden" name="learn" value={data.learn || ''}/>
					<input type="hidden" name="machine" value={data.machine || ''}/>
					<input type="hidden" name="event" value={data.event || ''}/>
					<label class="field">Email<input type="email" name="email" required autocomplete="username"/></label>
					<label class="field">Password<input type="password" name="password" required maxlength="256" autocomplete="current-password"/></label>
					<button class="action">Sign in</button>
				</form>
				<button class="secondary" on:click={() => useCode=true}>Use a one-time code</button>
				<p class="muted">Guests and members who forgot a password can use a code. Members can set a new password after signing in.</p>
			{:else if !data.mail || form?.email || manual}
				<form method="POST" action="?/verify" use:enhance class="stack">
					<input type="hidden" name="display" value={data.display || ''}/>
					<input type="hidden" name="learn" value={data.learn || ''}/>
					<input type="hidden" name="machine" value={data.machine || ''}/>
					<input type="hidden" name="event" value={data.event || ''}/>
					{#if form?.email}<input type="hidden" name="email" value={form.email}/>
					{:else}
						<p class="muted">Ask staff for a one-time code at your membership email.</p>
						<label class="field">Email<input type="email" name="email" required/></label>
					{/if}
					<label class="field">Sign-in code {form?.email || ''}<input name="code" autocomplete="one-time-code" inputmode="numeric" minlength="8" maxlength="8" required/></label>
					<button class="action">Sign in</button>
					{#if data.mail || form?.email}<button type="button" class="textlink" on:click={() => { form = null; manual = false; }}>{data.mail ? 'Request another code' : 'Use another email'}</button>{/if}
				</form>
			{:else}
				<form method="POST" action="?/request" use:enhance class="stack">
					<label class="field">Email<input type="email" name="email" required autocomplete="email"/></label>
					<button class="action">Email me a sign-in code</button>
					<button type="button" class="textlink" on:click={() => manual = true}>I have a code</button>
				</form>
			{/if}
			{#if useCode || form?.email}
				<button class="textlink" on:click={() => { useCode=false; manual=false; form=null; }}>Use a password</button>
			{/if}
		</section>
	{:else}
		<div class="row"><div><h1 class="heading">{data.member?.name || 'My account'}</h1><p class="muted break-all">{data.email}</p></div>
			<form method="POST" action="?/logout"><button class="secondary">Sign out</button></form>
		</div>
		<div class="grid md:grid-cols-2 gap-5 items-start">
			<div class="stack">
				{#if data.member}
					{#each data.activeSessions as session}
						<section class="panel stack">
							<span class="eyebrow">Active session</span>
							<h2 class="subheading">{session.name}</h2>
							<p class="muted">Started {when(session.session_start,data.timezone)}</p>
							<a class="action" href="/use/{session.resource_id}">View or end session</a>
						</section>
					{/each}
					<AccountOnboarding {data}/>
					<section class="panel stack">
						<h2 class="subheading">Membership</h2>
						<p>{data.member.plan || 'Membership'} · {data.member.billing}</p>
						{#if data.member.periodEnd}<p class="muted">{data.member.ending ? 'Scheduled end' : 'Billing period end'} · {when(data.member.periodEnd,data.timezone)}</p>{/if}
						<p class="muted">Resource access · {data.member.access}</p>
						{#if data.member.linked}
							<form method="POST" action="?/billing" class="flex flex-wrap gap-2">
								<button class="secondary">Manage billing &amp; renewal</button>
								{#if data.member.restart}<button class="action" name="restart" value="yes">Renew through Stripe</button>{/if}
							</form>
						{/if}
						<details><summary>{data.member.hasPassword ? 'Change password' : 'Create password'}</summary>
							<form method="POST" action="?/password" use:enhance class="stack mt-4">
								<p class="muted">Set your password within ten minutes of signing in. Other sessions will be signed out.</p>
								<input type="hidden" name="username" value={data.email} autocomplete="username"/>
								<PasswordFields/>
								<button class="action">Save password</button>
							</form>
						</details>
						<details><summary>Edit profile</summary>
							<form method="POST" action="?/profile" use:enhance class="stack mt-4">
								<label class="field">Name<input name="name" value={data.member.name} maxlength="120" required/></label>
								<label class="field">Address<textarea name="address" value={data.member.address || ''} maxlength="500"></textarea></label>
								<button class="action">Save profile</button>
							</form>
						</details>
					</section>
				{/if}
				<form id="notifications" class="panel stack" method="POST" action="?/consent" use:enhance>
					<h2 class="subheading">Email notifications</h2>
					<label class="muted"><input class="mr-2" type="checkbox" name="consent" value="yes" checked={data.subscribed}/>Email me news, events and upcoming classes.</label>
					<p class="muted">You can change this anytime. Account and ticket emails are separate.</p>
					<button class="secondary">Save email preferences</button>
				</form>
			</div>
			<section id="tickets" class="panel stack">
				<div class="row"><h2 class="subheading">My tickets</h2><a href="/community" class="textlink">Find events</a></div>
				{#each data.tickets as ticket}
					<div class="border-t pt-4 stack">
						<div><div class="font-semibold">{ticket.title}</div><p class="muted">{when(ticket.starts_at,data.timezone)}</p></div>
						{#if ticket.checked_in_at}<span class="text-green-800">Attended</span>
						{:else if ticket.status === 'issued'}
							<div class="row">
								<a class="secondary" href="/pass/{ticket.code}">View pass</a>
								{#if !ticket.price && ticket.upcoming}
									<form action="?/cancel" method="POST" on:submit={e => !confirm('Release your seat?') && e.preventDefault()}>
										<button class="textlink" name="id" value={ticket.id}>Cancel registration</button>
									</form>
								{/if}
							</div>
						{:else if ticket.status === 'reserved'}
							<form action="?/resume" method="POST"><button name="id" value={ticket.id} class="secondary">Resume checkout</button></form>
						{:else}<p class="muted">{ticket.status}</p>{/if}
					</div>
				{:else}<p class="muted">Your registrations will appear here.</p>{/each}
			</section>
		</div>
	{/if}
</div>
