<script>
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import TicketCamera from './TicketCamera.svelte';
	let form, code = '';
	async function submit(value) {
		code = value;
		await tick();
		form.requestSubmit();
	}
</script>
<div class="stack">
	<TicketCamera onCode={submit} />
	<form bind:this={form} method="POST" action="?/scan" {@attach enhance(() => async ({update}) => { code = ''; await update(); })} class="flex gap-2">
		<input aria-label="Ticket code" placeholder="Scan or paste code" class="input !mt-0 flex-1" name="code" required bind:value={code}/>
		<button class="action" type="submit">Check in</button>
	</form>
</div>
