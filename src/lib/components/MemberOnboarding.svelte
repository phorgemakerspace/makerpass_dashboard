<script>
	import { enhance } from '$app/forms';
	import WaiverHistory from './WaiverHistory.svelte';
	export let data;
	export let form;
	$: setup = form?.setup?.memberId === data.user.id ? form.setup : null;
	let copied = '';
	async function copy() {
		try {
			await navigator.clipboard.writeText(setup?.body || data.welcome.body);
			copied = 'Message copied';
		} catch { copied = 'Select the message to copy it.'; }
	}
</script>
{#if data.user.approval_pending || data.user.door}
	<section class="panel stack">
		<h2 class="subheading">Member onboarding</h2>
		{#if data.user.door}
			<p>{data.user.door} · {data.user.assigned ? 'Assigned' : 'Permission removed'}</p>
			<p class="muted">{data.user.title} · {data.user.trained ? 'Certified' : 'Training required'}</p>
			{#if !data.user.has_waiver_policy}<p class="problem">Publish a required waiver in Settings before entry can be granted.</p>{/if}
		{/if}
		{#if data.user.approval_pending && !data.user.archived_at}
			<form method="POST" action="?/approve" {@attach enhance()}>
				<button class="action">Approve membership</button>
			</form>
			<p class="muted">Approval leaves billing, local holds and safety requirements in place.</p>
		{/if}
	</section>
{/if}
<section class="panel stack">
	<h2 class="subheading">Waivers</h2>
	{#each data.waivers.pending as w}
		<details class="border-t pt-3">
			<summary class="cursor-pointer font-medium">{w.title} · v{w.revision} <span class="tag">{w.required ? 'Required for access' : 'Unsigned'}</span></summary>
			<p class="my-3 muted whitespace-pre-wrap break-words">{w.body}</p>
			{#if !data.user.archived_at}
				<form class="stack" method="POST" enctype="multipart/form-data" action="?/external">
					<h3 class="eyebrow">Record an existing waiver</h3>
					<input type="hidden" name="waiver" value={w.id}/>
					<label class="field">Signer<input name="signer" maxlength="160" value={data.user.name} required/></label>
					<label class="field">Date signed<input type="date" name="date" max={data.today} required/></label>
					<label class="field">Signed copy (PDF, PNG or JPEG up to 5 MB)<input type="file" name="file" accept=".pdf,.png,.jpg,.jpeg" /></label>
					<label class="field">Record location or reference, required without a file<input name="reference" maxlength="500"/></label>
					<label class="field"><input type="checkbox" required name="agree" value="yes"/> I verified this signed record covers the displayed waiver.</label>
					<button class="action">Mark complete</button>
				</form>
			{/if}
		</details>
	{:else}<p class="muted">No outstanding waivers.</p>{/each}
	<WaiverHistory records={data.waivers.records} memberId={data.user.id} />
</section>
<section class="panel stack">
	<div class="row"><h2 class="subheading">Welcome email</h2><span class="tag">{data.delivery?.status || 'Not sent'}</span></div>
	{#if data.hasPassword}
		<p class="muted">Account activated · Password set</p>
	{:else if !data.user.archived_at}
		<p class="muted">Create a private setup link for Gmail. A new link replaces any earlier invitation.</p>
		<form method="POST" action="?/setupLink" {@attach enhance()}>
			<button class="secondary">Create account link</button>
		</form>
		{#if setup}
			<div class="stack">
				<p class="muted">Send only to {setup.email}. The link expires in 24 hours.</p>
				<strong>{setup.subject}</strong>
				<textarea class="input" readonly rows="8" value={setup.body} aria-label="Welcome message with account link"></textarea>
				<button class="secondary" on:click={copy}>Copy welcome with link</button>
				{#if copied}<p class="muted">{copied}</p>{/if}
				<a class="textlink" href={setup.link} target="_blank" rel="noreferrer">Open account setup</a>
			</div>
		{/if}
	{/if}
	{#if data.delivery}<p class="muted break-all">{data.delivery.email} · {data.delivery.updated_at} UTC</p>{/if}
	{#if !data.user.archived_at && (!data.delivery || ['failed','skipped'].includes(data.delivery.status))}
		<details>
			<summary class="textlink cursor-pointer">Preview for {data.user.name}</summary>
			<p class="muted mt-4 break-all">{data.welcome.email}</p>
			<p class="font-medium my-3 break-words">{data.welcome.subject}</p>
			<p class="muted break-words whitespace-pre-wrap">{data.welcome.body}</p>
			{#if data.hasPassword}<button class="secondary my-3" on:click={copy}>Copy for Gmail</button>
			{:else}<p class="muted my-3">Email delivery includes a private account link. For Gmail, use Create account link above.</p>{/if}
			<p class="muted">{copied}</p>
			<form method="POST" action="?/welcome" class="flex gap-2 flex-wrap"
				on:submit={e => !confirm(e.submitter.value === 'send' ? 'Send this welcome message to ' + data.welcome.email + '?' : 'Record that you already sent this message?') && e.preventDefault()}>
				<input type="hidden" name="key" value={data.welcome.key}/>
				{#if data.mail}<button class="action" name="mode" value="send">Send welcome</button>{/if}
				<button class="secondary" name="mode" value="manual">Mark sent manually</button>
			</form>
		</details>
	{/if}
</section>
{#if data.training.length}
	<section class="panel stack"><h2 class="subheading">Learning</h2>
		{#each data.training as course}<p>{course.title}<br/><span class="muted">{course.validity} · Completed {course.completed_at} UTC{course.expires_at ? ' · Expires '+course.expires_at+' UTC' : ''}</span></p>{/each}
	</section>
{/if}
