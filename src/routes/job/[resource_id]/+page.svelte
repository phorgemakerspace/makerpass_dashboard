<script>
	export let data;
	export let form;
</script>
<svelte:head><title>Log job time | MakerPass</title></svelte:head>
<section class="panel stack max-w-md mx-auto">
	<span class="eyebrow">Machine usage</span>
	<h1 class="heading">{data.machine}</h1>
	<p class="muted">Signed in as {data.name}</p>
	{#if form?.minutes}
		<p class="notice" role="status">Saved {form.minutes} minutes for maintenance.</p>
		<a href="/account" class="action">Done</a>
		<a href="?" class="secondary" data-sveltekit-reload>Log another job</a>
	{:else if data.missing.length}
		<h2 class="subheading">Training required</h2>
		<p class="muted">Complete the following training before logging time on this machine. Staff can also verify training you completed in person.</p>
		{#each data.missing as item}
			<div class="border-t pt-4 stack">
				<strong>{item.title}</strong>
				{#if item.available}
					<a class="action" href="/learning/{item.course}?machine={data.key}">Open training</a>
				{:else}<p class="muted">Online training is unavailable. Contact staff.</p>{/if}
			</div>
		{/each}
		<a class="secondary" href="/job/{data.key}" data-sveltekit-reload>Check training again</a>
	{:else}
		{#if form?.error}<p class="problem">{form.error}</p>{/if}
		<form method="POST" class="stack">
			<input name="request_id" type="hidden" value={data.requestId} />
			<label class="field">Job time in minutes<input type="number" name="minutes" inputmode="numeric" min="1" max="1440" required placeholder="45" /></label>
			<label class="field">Job notes (optional)<textarea rows="3" maxlength="300" name="note"></textarea></label>
			<p class="muted">Enter actual run time after the job finishes. Staff will see your name, time and notes.</p>
			<button class="action">Save job time</button>
		</form>
	{/if}
</section>
