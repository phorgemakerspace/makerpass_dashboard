<script>
	import { agreement } from '$lib/waiver-text.js';
	import WaiverHistory from './WaiverHistory.svelte';
	export let data;
</script>
{#if data.waivers.pending.length || data.waivers.records.length}
	<section class="panel stack">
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
