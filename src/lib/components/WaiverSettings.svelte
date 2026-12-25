<script>
	import { enhance } from '$app/forms';
	export let data;
	let editing = null;
	function confirmPolicy({formData,cancel}) {
		const message = formData.get('policy') === 'required'
			? 'Block new door and machine access for everyone missing this waiver?'
			: 'Remove this requirement? Existing signatures will be retained. New subscribers need at least one required waiver for automatic entry.';
		if (!confirm(message)) cancel();
	}
	function save({cancel}) {
		if (!confirm('Publish to all members? Everyone must complete this version separately. Required waivers block new door and machine access immediately.')) return cancel();
		return async ({update,result}) => {
			await update();
			if (result.type === 'success') editing = null;
		};
	}
</script>
<div class="stack">
	<div class="panel stack">
		<div class="row"><h2 class="subheading">Published waivers</h2>
			<button class="action" on:click={() => editing = {}}>New waiver</button>
		</div>
		<p class="muted">Members sign from My account. Open a member profile to record an existing signed copy. Required waivers block new door and machine scans until complete.</p>
		{#each data.waivers as w}
			<div class="border-t pt-4 stack">
				<div class="row">
					<strong class="break-words">{w.title} · v{w.revision}</strong>
					<span class="tag">{w.required ? 'Required for access' : 'Optional'}</span>
				</div>
				<details><summary class="muted">View text · {data.pending.find(p => p.waiver_id === w.id)?.n || 0} unsigned</summary>
					<p class="whitespace-pre-wrap break-words mt-3">{w.body}</p>
				</details>
				<form method="POST" action="?/policy&tab=waivers" {@attach enhance(confirmPolicy)} class="flex flex-wrap gap-2">
					<input type="hidden" name="id" value={w.id}/>
					<button class="secondary" name="policy" value={w.required ? 'optional' : 'required'}>{w.required ? 'Make optional' : 'Require for access'}</button>
					<button class="secondary" type="button" on:click={() => editing = w}>Revise</button>
					<button class="caution" name="policy" value="retire">Retire</button>
				</form>
			</div>
		{:else}<p class="muted">No waivers published yet. Start with your organization’s approved text.</p>{/each}
	</div>
	{#if editing}
		{#key editing.id}
			<form method="POST" action="?/publish&tab=waivers" {@attach enhance(save)} class="panel stack">
				<h2 class="subheading">{editing.id ? 'New revision' : 'Create waiver'}</h2>
				<input type="hidden" name="previous" value={editing.id || ''}/>
				<label class="field">Waiver title<input required name="title" maxlength="160" value={editing.title || ''}/></label>
				<label class="field">Full waiver text<textarea required name="body" maxlength="60000" rows="12" value={editing.body || ''}></textarea></label>
				<label class="field"><input type="checkbox" name="required" checked={!!editing.required}/> Require before resource access</label>
				<p class="muted">Publishing a new version keeps previous records and requests new signatures. Publish as optional first to collect existing waivers.</p>
				<div class="row"><button class="action">Publish waiver</button><button class="secondary" type="button" on:click={() => editing = null}>Cancel</button></div>
			</form>
		{/key}
	{/if}
</div>
