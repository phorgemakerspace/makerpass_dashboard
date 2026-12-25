<script>
	import { enhance } from '$app/forms';
	import { formatDuration, jobDuration } from '$lib/utils.js';
	export let data;
	export let form;
	let days = '', hours = '', minutes = '', saving = false, attempted = false;
	$: duration = jobDuration(hours, minutes, days);

	function save({ cancel }) {
		attempted = true;
		if (saving || duration.error) return cancel();
		saving = true;
		return async ({ update }) => {
			try { await update({ reset:false, navigate:false }); }
			finally { saving = false; }
		};
	}
</script>
<svelte:head><title>Log job time | MakerPass</title></svelte:head>
<section class="panel stack max-w-md mx-auto">
	<span class="eyebrow">Machine usage</span>
	<h1 class="heading">{data.machine}</h1>
	<p class="muted">Signed in as {data.name}</p>
	{#if form?.minutes}
		<p class="notice" role="status">Saved {formatDuration(form.minutes)} for maintenance.</p>
		<a href="/account" class="action">Done</a>
		<a href={data.controlled ? '?log=1' : '?'} class="secondary" data-sveltekit-reload>Log another job</a>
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
		{#if data.controlled}<p class="notice">Session time is recorded automatically. Only add untracked time here.</p>{/if}
		<form method="POST" class="stack" {@attach enhance(save)}>
			<input name="request_id" type="hidden" value={data.requestId} />
			<fieldset class="min-w-0">
				<legend class="subheading">Job time</legend>
				<p id="time-hint" class="muted mt-1">Enter the run time or slicer estimate. Leave unused fields blank.</p>
				<div class="grid grid-cols-3 gap-2 mt-4">
					<label class="field">Days
						<input type="text" name="days" bind:value={days} inputmode="numeric" pattern="[0-9]*"
							autocomplete="off" aria-describedby="time-hint time-summary" placeholder="0" />
					</label>
					<label class="field">Hours
						<input type="text" name="hours" bind:value={hours} inputmode="numeric" pattern="[0-9]*"
							autocomplete="off" aria-describedby="time-hint time-summary" placeholder="0" />
					</label>
					<label class="field">Minutes
						<input type="text" name="minutes" bind:value={minutes} inputmode="numeric" pattern="[0-9]*"
							autocomplete="off" aria-describedby="time-hint time-summary" placeholder="0" />
					</label>
				</div>
				<div id="time-summary" class="mt-3 text-sm" aria-live="polite">
					{#if duration.minutes}
						<span class="muted">Total</span> <strong class="ml-1">{formatDuration(duration.minutes)}</strong>
					{:else if attempted || days || hours || minutes}
						<span class="text-red-700">{duration.error}</span>
					{:else}
						<span class="muted">You can also enter total hours or total minutes.</span>
					{/if}
				</div>
			</fieldset>
			<details>
				<summary class="textlink cursor-pointer">Add a note (optional)</summary>
				<textarea aria-label="Job notes" class="input" rows="3" maxlength="300" name="note"></textarea>
			</details>
			<button class="action min-h-12" disabled={saving}>{saving ? 'Saving…' : 'Save job time'}</button>
			<p class="muted">Staff can see your name, time and notes.</p>
		</form>
	{/if}
	{#if data.controlled}<a class="textlink" href="/use/{data.key}">Back to machine</a>{/if}
</section>

<style>
	.field input[name] {
		font-size: 1.5rem;
		font-variant-numeric: tabular-nums;
		min-height: 3.5rem;
	}
</style>
