<script>
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import { when } from '$lib/event-format.js';
	export let data;
	export let form;
	let busy = false, tick = Date.now();
	$: offset = data.now - Date.now();
	$: now = tick + offset;
	$: last = data.last;
	$: running = last && !last.session_end;
	$: remaining = Math.max(0,Math.ceil((data.expires-now)/1000));
	$: machine = data.kind === 'machine';

	function duration(ms) {
		const s = Math.max(0,Math.floor(ms/1000));
		return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':');
	}
	onMount(() => {
		const clock = setInterval(() => tick = Date.now(),500);
		const poll = setInterval(() => {
			if (running && !busy && document.visibilityState === 'visible') invalidateAll();
		},5000);
		return () => { clearInterval(clock); clearInterval(poll); };
	});

	function confirmAction({cancel}) {
		if (busy) return cancel();
		busy = true;
		return async ({result,update}) => {
			try {
				if (result.type === 'error') form = { error:'No confirmation received. Check the local controller.' };
				else await update({reset:false});
				if (result.type !== 'success') await invalidateAll();
			} finally { busy = false; }
		};
	}
</script>
<svelte:head><title>{data.name} | MakerPass</title><meta name="robots" content="noindex,nofollow"/></svelte:head>

<div class="max-w-md mx-auto stack">
	<section class="panel stack">
		<div class="row">
			<div class="eyebrow">{machine ? data.category || 'Machine' : 'Door'} · {data.key}</div>
			<span class="tag" class:good={data.online}>{data.online ? 'Connected' : 'Offline'}</span>
		</div>
		<div><h1 class="heading">{data.name}</h1><p class="muted mt-1 break-words">Signed in as {data.member}</p></div>
		{#if busy}
			<p class="notice" role="status">Waiting for the controller…</p>
		{:else if form?.error}
			<p class="problem" role="alert">{form.error}</p>
		{:else if form?.message}
			<p class="notice" role="status">{machine && last?.session_end ? 'Session ended.' : form.message}</p>
		{/if}
		{#if running}
			<div class="bg-gray-900 text-white rounded-xl py-6 text-center">
				<p class="text-sm text-gray-200">Session time</p>
				<div class="font-semibold text-4xl tabular-nums my-2">{duration(now-Date.parse(last.session_start))}</div>
				<p class="text-xs text-gray-300">Started {when(last.session_start,data.timezone)}</p>
			</div>
			{#if !data.online}<p class="problem">No connection. Verify the machine is off locally and contact staff. The session is still open.</p>{/if}
			<form method="POST" use:enhance={confirmAction}>
				<input type="hidden" name="session" value={last.id}/>
				<button class="action w-full min-h-12" name="operation" value="stop" disabled={busy || !data.online}>End session</button>
			</form>
			<p class="muted">Use the machine’s local stop controls first. You can reopen this page from My account.</p>
		{:else if !data.decision.granted}
			{#if data.decision.reason === 'training_required'}
				<h2 class="subheading">Training required</h2>
				<p class="muted">Complete your required training, then scan the display again.</p>
				<a class="action" href="/learning">Open learning</a>
			{:else if data.decision.reason === 'waiver_required'}
				<p class="problem">Complete your required waiver in My account and scan again.</p>
			{:else}
				<p class="problem">{data.decision.message}</p>
			{/if}
		{:else if data.code && remaining > 0}
			<div class="border-t pt-4 stack">
				<p class="text-sm">Confirm only if you are at this {data.kind} and the name matches the display.</p>
				<form method="POST" use:enhance={confirmAction}>
					<input type="hidden" name="code" value={data.code}/>
					<button class="action w-full min-h-12" name="operation" value={machine ? 'start' : 'unlock'} disabled={busy}>
						{machine ? 'Start session' : 'Unlock door'}
					</button>
				</form>
				<div class="stack gap-1">
					<progress class="w-full h-2 accent-[var(--primary-color)]" max="30" value={remaining} aria-label="Time to confirm"></progress>
					<p class="muted tabular-nums">Code expires in {remaining}s</p>
				</div>
			</div>
		{:else if !busy && !form?.message && !form?.error}
			<p class="problem">{data.online ? 'Code expired or already used. Scan the current display.' : 'Controller offline. Check the local display or contact staff.'}</p>
		{/if}
	</section>
	{#if last?.session_end}
		<section class="panel stack">
			<div class="row"><h2 class="subheading">Last session</h2>
				<strong class="text-xl tabular-nums">{duration(Date.parse(last.session_end)-Date.parse(last.session_start))}</strong></div>
			<p class="muted">Started {when(last.session_start,data.timezone)}<br/>Ended {when(last.session_end,data.timezone)}</p>
		</section>
	{/if}
	<a class="secondary" href="/account">My account</a>
</div>
