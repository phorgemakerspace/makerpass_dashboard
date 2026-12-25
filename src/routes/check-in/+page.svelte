<script>
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import TicketCamera from '$lib/components/TicketCamera.svelte';
	import { when } from '$lib/event-format.js';
	let token = '', event, code = '', checking = false, pending, feedback, clearResult;
	let message = 'Checking access…';
	const storageKey = 'makerpass-scanner';

	function finish(reason) {
		token = '';
		event = feedback = null;
		code = '';
		clearTimeout(clearResult);
		pending?.abort();
		try { sessionStorage.removeItem(storageKey); } catch { /* Storage can be disabled. */ }
		message = reason;
	}

	function invalidQR() {
		clearTimeout(clearResult);
		feedback = { ok: false, title: 'Not admitted', detail: 'This QR is not a MakerPass ticket.' };
		clearResult = setTimeout(() => feedback = null, 4000);
	}

	async function request(value) {
		if (!token || checking) return;
		const scan = value !== undefined;
		if (scan) {
			checking = true;
			feedback = null;
			clearTimeout(clearResult);
		}
		pending?.abort();
		const controller = pending = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 10000);
		try {
			const response = await fetch('/check-in/scan', {
				method: scan ? 'POST' : 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store',
				headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
				body: scan ? JSON.stringify({ code: value }) : undefined, signal: controller.signal
			});
			const result = await response.json();
			if (controller !== pending || !token) return;
			if (response.status === 401) return finish(result.error);
			if (scan && [400,409].includes(response.status)) {
				feedback = { ok: false, title: 'Not admitted', detail: result.error };
			} else if (response.ok) {
				const { name, ...details } = result;
				event = details;
				message = '';
				if (scan) {
					feedback = { ok: true, title: 'Checked in', detail: name };
					code = '';
				}
			} else throw new Error();
		} catch {
			if (pending !== controller || !token) return;
			if (scan) feedback = { ok: false, title: 'Check-in unconfirmed', detail: 'Check your connection and ask staff to verify this ticket.' };
			else message = 'Unable to refresh check-in. Check your connection.';
		} finally {
			clearTimeout(timeout);
			if (scan) {
				checking = false;
				if (feedback) clearResult = setTimeout(() => feedback = null, feedback.ok ? 3000 : 5000);
			}
		}
	}

	onMount(() => {
		// The secret arrives in the fragment, outside HTTP requests and server access logs.
		const fragment = location.hash.slice(1);
		// A second invite pasted into this tab must not keep scanning for the first event.
		const switchInvite = () => { if (location.hash) location.reload(); };
		window.addEventListener('hashchange', switchInvite);
		if (fragment) tick().then(() => goto('/check-in', { shallow: true, replace: true }));
		try {
			if (fragment) sessionStorage.setItem(storageKey, fragment);
			token = fragment || sessionStorage.getItem(storageKey);
		} catch { token = fragment; }
		if (!token) message = 'Open the private check-in link from your event organizer.';
		else request();
		const interval = setInterval(() => { if (!document.hidden) request(); }, 20000);
		return () => {
			window.removeEventListener('hashchange', switchInvite);
			clearInterval(interval);
			clearTimeout(clearResult);
			pending?.abort();
		};
	});
</script>

<svelte:head>
	<title>Volunteer check-in | MakerPass</title>
	<meta name="robots" content="noindex,nofollow" />
	<meta name="referrer" content="no-referrer" />
</svelte:head>

<div class="max-w-lg mx-auto text-gray-900 space-y-4">
	{#if event}
		<div class="flex justify-between gap-3 items-start">
			<div class="min-w-0">
				<h1 class="text-xl font-bold break-words">{event.title}</h1>
				<p class="muted mt-1 break-words">{when(event.starts_at,event.timezone)}<br/>{event.location}</p>
			</div>
			<div class="text-center shrink-0">
				<div class="text-lg font-semibold tabular-nums">{event.attended} / {event.booked}</div>
				<p class="muted">Checked in</p>
			</div>
		</div>
		<div role="status" aria-live="polite" aria-atomic="true">
			{#if feedback}
				<div class="rounded-xl px-4 py-3 text-white break-words {feedback.ok ? 'bg-emerald-700' : 'bg-red-800'}">
					<p class="font-bold text-lg">{feedback.ok ? '✓' : '×'} {feedback.title}</p>
					<p>{feedback.detail}</p>
				</div>
			{:else}
				<div class="bg-white border rounded-xl p-4 text-center text-sm font-medium">
					{checking ? 'Checking ticket…' : 'Scan a ticket or enter its code below.'}
				</div>
			{/if}
		</div>
		{#if message}<p class="problem">{message}</p>{/if}
		<TicketCamera continuous onCode={request} onInvalid={invalidQR} busy={checking} />
		<form on:submit|preventDefault={() => request(code.trim())} class="flex gap-2">
			<input aria-label="Ticket code" class="input !mt-0 flex-1 !text-base" placeholder="Ticket code" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="64" required bind:value={code} />
			<button class="secondary min-h-12" disabled={checking || !code.trim()}>Check in</button>
		</form>
		<button class="textlink block mx-auto py-3" on:click={() => finish('Check-in closed on this device. Reopen your invitation to scan again.')}>Finish check-in</button>
	{:else}
		<div class="panel stack">
			<h1 class="heading">Volunteer check-in</h1>
			<p class="muted" role="status">{message}</p>
			{#if token}<button class="action" on:click={() => request()}>Retry</button>{/if}
		</div>
	{/if}
</div>
