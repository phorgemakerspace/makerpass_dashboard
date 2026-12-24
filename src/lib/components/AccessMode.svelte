<script>
	export let resource;
	$: if (resource.type === 'door' && resource.mode === 'manual') resource.mode = 'qr';
</script>

<label class="field">Access method
	<select name="mode" required bind:value={resource.mode}>
		<option value="qr">Rotating QR display</option>
		<option value="rfid">RFID reader</option>
		{#if resource.type === 'machine'}<option value="manual">Printed QR label · job time only</option>{/if}
	</select>
</label>
{#if resource.mode === 'qr'}
	<p class="muted">Sign in, scan and confirm on a phone. Pair the screen in Details. Changing the method or resource type clears the pairing.</p>
{:else if resource.mode === 'manual'}
	<p class="muted">Signed-in members report time manually. This label cannot activate equipment.</p>
{:else if resource.type === 'machine'}
	<label class="field"><input type="checkbox" name="require_card_present" bind:checked={resource.require_card_present}/> Require card present during use</label>
{/if}
