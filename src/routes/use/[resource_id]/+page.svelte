<script>
	import { enhance } from '$app/forms';
	import { refreshAll, goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { when } from '$lib/event-format.js';
	export let data;
	export let form;
	let busy = false, tick = Date.now(), scanForm, skipped = false;
	$: offset = data.now - Date.now();
	$: now = tick + offset;
	$: last = data.last;
	$: running = last && !last.session_end;
	$: machine = data.kind === 'machine';

	function duration(ms) {
		const s = Math.max(0,Math.floor(ms/1000));
		return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':');
	}
	onMount(() => {
		// A scan is a single foreground visit. Polls, history restores and
		// changes in eligibility must never start a new session.
		// Wait for SvelteKit to finish hydration before changing history or submitting.
		queueMicrotask(() => {
			const code = new URL(location.href).searchParams.get('code');
			if (code) goto(location.pathname, { shallow: true, replace: true });
			if (data.staticAccess || !scanForm) return;
			const navigation = performance.getEntriesByType('navigation')[0];
			if (code === data.code && window.top === window && document.visibilityState === 'visible' &&
				!document.prerendering && navigation?.type === 'navigate') {
				scanForm.requestSubmit();
			} else skipped = true;
		});

		const clock = setInterval(() => tick = Date.now(),500);
		const poll = setInterval(() => {
			if (running && !busy && document.visibilityState === 'visible') refreshAll();
		},5000);
		return () => { clearInterval(clock); clearInterval(poll); };
	});

	async function requestAccess() {
		if (busy || !data.staticAccess || running || !data.online || !data.decision.granted ||
			window.top !== window || document.visibilityState !== 'visible') return;
		const key = data.key;
		const operation = machine ? 'start' : 'unlock';
		const post = async body => {
			const response = await fetch('/use/' + encodeURIComponent(key) + '/challenge', {
				method:'POST', headers:{'content-type':'application/json'}, redirect:'error',
				body:JSON.stringify({ operation, ...body }), signal:AbortSignal.timeout(12000)
			});
			return response.json();
		};
		busy = true;
		form = null;
		try {
			const challenge = await post({phase:'issue'});
			if (challenge.error) form = challenge;
			else if (key === data.key && document.visibilityState === 'visible' && challenge.nonce)
				form = await post({phase:'redeem',nonce:challenge.nonce});
		} catch {
			form = { error:'No confirmation received. Check the controller before trying again.' };
		} finally {
			busy = false;
			await refreshAll();
		}
	}

	function submitAccess({cancel}) {
		if (busy) return cancel();
		busy = true;
		return async ({result,update}) => {
			try {
				if (result.type === 'error') form = { error:'No confirmation received. Check the local controller.' };
				else await update({ reset: false, navigate: false });
				if (result.type !== 'success') await refreshAll();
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
			<p class="notice" role="status">{running ? 'Ending session…' : machine ? 'Starting session…' : 'Unlocking door…'}</p>
		{:else if form?.error}
			<p class="problem" role="alert">{form.error}</p>
		{:else if form?.message}
			<p class="notice" role="status">{form.message}</p>
		{/if}
		{#if running}
			<div class="bg-gray-900 text-white rounded-xl py-6 text-center">
				<p class="text-sm text-gray-200">Session time</p>
				<div class="font-semibold text-4xl tabular-nums my-2">{duration(now-Date.parse(last.session_start))}</div>
				<p class="text-xs text-gray-300">Started {when(last.session_start,data.timezone)}</p>
			</div>
			{#if !data.online}<p class="problem">No connection. Verify the machine is off locally and contact staff. The session is still open.</p>{/if}
			<form method="POST" {@attach enhance(submitAccess)}>
				<input type="hidden" name="session" value={last.id}/>
				<button class="action w-full min-h-12" name="operation" value="stop" disabled={busy || !data.online}>End session</button>
			</form>
			<p class="muted">Use the machine’s local stop controls first. You can reopen this page from My account.</p>
		{:else if !data.decision.granted}
			{#if data.decision.reason === 'waiver_required' || data.missing.length}
				{#if data.decision.reason === 'waiver_required'}
					<h2 class="subheading">Waiver required</h2>
					<a class="action" href="/account#waivers">Review and sign waivers</a>
				{/if}
				{#if data.missing.length}
					<h2 class="subheading">Training required</h2>
					{#each data.missing as item}
						<div class="stack gap-2">
							<p class="break-words">{item.title}</p>
							{#if item.available}
								<a class="action" href="/learning/{item.course}">Open training</a>
							{:else}
								<p class="muted">Contact staff for training.</p>
							{/if}
						</div>
					{/each}
				{/if}
				<p class="muted">{data.staticAccess ? 'Return to this page after completing the requirements.' : 'Once you’ve completed the requirements, scan the display again.'}</p>
			{:else}
				<p class="problem">{data.decision.message}</p>
			{/if}
		{:else if data.staticAccess}
			{#if data.online}
				<p class="muted">{machine ? 'Start only when you are at the machine. Session time counts toward maintenance.' : 'Tap Unlock when you are at the door.'}</p>
				<button type="button" class="action w-full min-h-12" disabled={busy} on:click={requestAccess}>
					{machine ? 'Start session' : 'Unlock'}
				</button>
				<noscript><p class="problem">Enable JavaScript to request access.</p></noscript>
			{:else}
				<p class="problem">Controller offline. Check with staff.</p>
				<button class="secondary" on:click={() => refreshAll()}>Check again</button>
			{/if}
			{#if data.manual}
				<div class="border-t pt-4 stack">
					<p class="muted">Ran a job without a session? Log only time that wasn’t tracked automatically.</p>
					<a class="secondary" href="/job/{data.key}?log=1">Log job time</a>
				</div>
			{/if}
		{:else if data.code && !skipped && !form}
			<form hidden method="POST" action="/use/{data.key}" bind:this={scanForm} {@attach enhance(submitAccess)}>
				<input type="hidden" name="code" value={data.code}/>
				<input type="hidden" name="operation" value={machine ? 'start' : 'unlock'}/>
			</form>
			<noscript><p class="problem">Enable JavaScript and scan the display again.</p></noscript>
		{:else if !busy && !form?.message && !form?.error}
			<p class="problem">{data.online ? 'Code expired or unavailable. Scan the current display in your browser.' : 'Controller offline. Check the local display or contact staff.'}</p>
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
