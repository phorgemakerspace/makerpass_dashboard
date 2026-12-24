<script>
	export let data;
	export let form;
	let editing = null;
	const placeholders = '{{name}}, {{account}}, {{events}}';
</script>
<svelte:head><title>Waivers &amp; welcome | MakerPass</title></svelte:head>
<div class="workspace">
	<a class="textlink" href="/users">← Members</a>
	<h1 class="heading">Waivers &amp; welcome</h1>
	{#if form?.error}<p class="problem">{form.error}</p>{/if}
	{#if form?.message}<p class="notice">{form.message}</p>{/if}
	<div class="grid lg:grid-cols-2 gap-6 items-start">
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
						<form method="POST" action="?/policy" class="flex flex-wrap gap-2"
							on:submit={e => !confirm(e.submitter.value === 'required' ? 'Block new door and machine access for everyone missing this waiver?' : 'Remove this requirement? Existing signature records will be retained.') && e.preventDefault()}>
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
					<form method="POST" action="?/publish" class="panel stack"
						on:submit={e => !confirm('Publish to all members? Everyone must complete this version separately. Required waivers block new door and machine access immediately.') && e.preventDefault()}>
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
		<div class="stack">
			<form method="POST" action="?/welcome" class="panel stack">
				<h2 class="subheading">Welcome email</h2>
				<p class="muted">Personalize the subject and message with {placeholders}.</p>
				<label class="field">Subject<input required name="subject" maxlength="160" value={data.template.subject}/></label>
				<label class="field">Message<textarea required name="body" rows="10" maxlength="30000" value={data.template.body}></textarea></label>
				<label class="field"><input name="automatic" type="checkbox" checked={!!data.template.automatic && data.mail} disabled={!data.mail}/> Automatically welcome staff-created members</label>
				<p class="muted">{data.mail ? 'New Stripe subscriptions automatically get a setup link when active or trialing. Bulk sync is excluded. A single-use setup link is added at delivery.' : 'Email delivery is off. Use Create account link on a member profile to prepare a welcome for Gmail.'}</p>
				<button class="action">Save welcome email</button>
			</form>
			<section class="panel stack">
				<h3 class="eyebrow">Saved preview</h3>
				<strong class="break-words">{data.sample.subject}</strong>
				<p class="muted whitespace-pre-wrap break-words">{data.sample.body}</p>
			</section>
		</div>
	</div>
</div>
