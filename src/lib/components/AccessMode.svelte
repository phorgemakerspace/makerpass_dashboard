<script>
	export let resource;
	let printed = resource.mode !== 'qr';
	let action = printed ? resource.mode : 'static';
	$: if (resource.type === 'door') action = 'static';
</script>

<label class="field">Access method
	<select required bind:value={printed}>
		<option value={false}>Rotating QR display</option>
		<option value={true}>Static QR label</option>
	</select>
</label>
<input type="hidden" name="mode" value={printed ? action : 'qr'}/>
{#if !printed}
	<p class="muted">Eligible members get automatic access when they scan the display. Pair the controller in Details.</p>
{:else}
	{#if resource.type === 'machine'}
		<label class="field">Label actions
			<select required bind:value={action}>
				<option value="static">Start and end sessions</option>
				<option value="manual">Log job time only</option>
				<option value="both">Sessions and manual job logging</option>
			</select>
		</label>
	{/if}
	{#if action === 'manual'}
		<p class="muted">Members sign in and report time toward maintenance. No controller is needed.</p>
	{:else}
		<p class="muted">Members sign in and tap {resource.type === 'door' ? 'Unlock' : 'Start session'}. Pair a controller in Details. No screen is needed.</p>
		<p class="notice">Anyone with a copy of this label can open it remotely. Eligible members can request access from anywhere.</p>
	{/if}
{/if}
