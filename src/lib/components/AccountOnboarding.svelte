<script>
	import { agreement } from '$lib/waiver-text.js';
	import WaiverHistory from './WaiverHistory.svelte';
	export let data;
	$: entry = data.onboarding;
</script>
{#if entry?.assigned || entry?.approval_pending}
	<section class="panel stack">
		<h2 class="subheading">{entry.assigned ? entry.door : 'Member onboarding'}</h2>
		{#if entry.assigned}
			<div class="row"><span>Account password</span><span class="tag" class:good={entry.has_password}>{entry.has_password ? 'Created' : 'Set under Membership'}</span></div>
			<div class="row"><span>{entry.title}</span>
				{#if entry.trained}<span class="tag good">Certified</span>
				{:else if entry.available}<a class="action" href="/learning/{entry.course}">Open safety course</a>
				{:else}<span class="muted">Contact staff for training.</span>{/if}
			</div>
			<div class="row"><span>Required waivers</span>
				{#if !entry.has_waiver_policy}<span class="muted">Waiting for staff to publish</span>
				{:else if data.waivers.pending.some(w => w.required)}<a class="textlink" href="#waivers">Review and sign</a>
				{:else}<span class="tag good">Signed</span>{/if}
			</div>
		{/if}
		{#if entry.approval_pending}<p class="notice">Waiting for manager approval. You can finish your other steps now.</p>
		{:else if entry.assigned && data.member.access === 'Enabled'}
			<p class="notice">{entry.door_enabled ? 'Ready for entry. Scan the QR display at the door.' : 'The door is currently disabled. Contact staff.'}</p>
		{/if}
	</section>
{/if}
{#if data.waivers.pending.length || data.waivers.records.length}
	<section id="waivers" class="panel stack scroll-mt-4">
		<h2 class="subheading">My waivers</h2>
		{#each data.waivers.pending as w}
			<details class="border-t pt-3">
				<summary>{w.title} · v{w.revision} <span class="tag">{w.required ? 'Required for access' : 'Optional'}</span></summary>
				<p class="whitespace-pre-wrap break-words my-5">{w.body}</p>
				<form method="POST" action="?/sign" class="stack">
					<input type="hidden" name="waiver" value={w.id}/>
					<label class="field">Full name as signature<input name="signer" autocomplete="name" required maxlength="160"/></label>
					<label class="field"><input type="checkbox" name="agree" value="yes" required/> {agreement}</label>
					<button class="action">Sign waiver</button>
				</form>
			</details>
		{:else}<p class="notice">All current waivers completed.</p>{/each}
		<WaiverHistory records={data.waivers.records}/>
	</section>
{/if}
<section class="panel stack">
	<div class="row"><h2 class="subheading">Learning</h2><a class="secondary" href="/learning">Open learning</a></div>
	{#each data.machineTraining as item}
		<div class="row border-t pt-3">
			<div><strong>{item.machine}</strong><p class="muted">{item.title}</p></div>
			{#if !item.trained && data.available.includes(item.course)}
				<a class="textlink" href="/learning/{item.course}">Open required training</a>
			{:else}
				<span class="tag" class:good={item.trained}>{item.trained ? 'Trained' : 'Ask staff for training'}</span>
			{/if}
		</div>
	{/each}
	{#each data.training as c}<p class="muted">{c.title} · {c.validity}{c.expires_at ? ' · Expires '+c.expires_at+' UTC' : ''}</p>{/each}
</section>
