<script>
	export let resource;
	$: if (resource.type === 'door' && resource.mode === 'manual') resource.mode = 'qr';
</script>

<label class="field">Access method
	<select name="mode" required bind:value={resource.mode}>
		<option value="qr">Rotating QR display</option>
		{#if resource.type === 'machine'}<option value="manual">Printed QR label · job time only</option>{/if}
	</select>
</label>
{#if resource.mode === 'qr'}
	<p class="muted">Scanning automatically unlocks the door or starts a session for eligible members. Pair the screen in Details. Changing the method or resource type clears the pairing.</p>
{:else if resource.mode === 'manual'}
	<p class="muted">Signed-in members report time manually. This label cannot activate equipment.</p>
{/if}
