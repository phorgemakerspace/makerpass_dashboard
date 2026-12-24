<script>
	import { downloadCsv } from '$lib/csv.js';
	let copyStatus = '';
	async function copyDraft() {
		try {
			await navigator.clipboard.writeText(current.body + '\n\nReply with Unsubscribe to stop receiving these emails.');
			copyStatus = 'Copied for Gmail';
		} catch { copyStatus = 'Select the message above to copy it.'; }
	}
	function exportList() {
		downloadCsv('makerpass-subscribers.csv', [['Email','Unsubscribe URL'], ...data.recipients.map(r => [r.email, data.origin + '/unsubscribe/' + r.token])]);
	}
	export let data;
	export let form;
	$: current = data.campaigns.find(item => item.id === data.selected);
</script>
<svelte:head><title>Newsletters | MakerPass</title></svelte:head>
<div class="workspace">
	<div class="row"><h1 class="heading">Newsletters</h1><a class="action" href="/newsletters?draft=new">+ New draft</a></div>
	{#if !data.mail}<p class="panel muted">Manual delivery · Copy the message into Gmail and use Bcc for the opted-in addresses. Record unsubscribe replies below.</p>{/if}
	{#if form?.error}<p class="problem">{form.error}</p>{/if}
	{#if form?.message}<p class="notice">{form.message}</p>{/if}
	<div class="grid md:grid-cols-3 gap-5 items-start">
		<div class="stack">
			<div class="panel"><div class="heading">{data.subscribers}</div><h2 class="subheading">Subscribed addresses</h2>
				<p class="muted mt-2">Sign in to manage preferences in <a class="textlink" href="/account">My account</a>. Automated messages include an unsubscribe link.</p>
				<button class="secondary mt-3" disabled={!data.subscribers} on:click={exportList}>Export opted-in CSV</button>
				<details class="mt-4"><summary>Record a request</summary>
					<form method="POST" action="?/consent" class="stack mt-3">
						<label class="field">Email<input type="email" name="email" required /></label>
						<label class="muted"><input type="checkbox" name="confirmed"/> This person explicitly asked to subscribe.</label>
						<div class="row"><button class="secondary" name="choice" value="subscribe">Subscribe</button>
							<button class="caution" name="choice" value="remove">Unsubscribe</button></div>
					</form>
				</details>
			</div>
			<section class="panel stack">
				<h2 class="subheading">Campaigns</h2>
				{#each data.campaigns as item}
					<a class="border-t pt-3" href="/newsletters?draft={item.id}">
						<p class="font-medium break-words">{item.subject}</p>
						<p class="muted">{item.sent_at ? item.sent + ' of ' + item.total + ' sent' : 'Draft'}</p>
					</a>
				{:else}<p class="muted">No campaigns yet.</p>{/each}
			</section>
		</div>
		<div class="md:col-span-2 stack">
			{#key current?.id}
				{#if current}
					<section class="panel stack">
						<p class="eyebrow">{current.sent_at ? 'Delivery report' : 'Preview saved draft'}</p>
						<h2 class="subheading break-words">{current.subject}</h2>
						<p class="whitespace-pre-wrap break-words">{current.body}</p>
						{#if current.sent_at}
							<p class="muted">{current.sent} sent · {current.failed} failed · {current.skipped} skipped · {current.total-current.sent-current.failed-current.skipped} pending</p>
							<a class="textlink" href="/newsletters?draft={current.id}" data-sveltekit-reload>Refresh delivery report</a>
						{:else}
							<button class="secondary" on:click={copyDraft}>Copy message for Gmail</button>
							{#if copyStatus}<p class="muted">{copyStatus}</p>{/if}
							{#if data.mail}<form method="POST" action="?/send" class="stack pt-4 border-t">
								<input type="hidden" name="id" value={current.id}/>
								<input type="hidden" name="key" value={data.key}/>
								<label class="muted"><input type="checkbox" name="confirm" value="yes" required class="mr-2"/>Send this saved version to all {data.subscribers} opted-in recipients.</label>
								<button class="action" disabled={!data.mail || !data.subscribers}>Send newsletter</button>
							</form>{/if}
						{/if}
					</section>
				{/if}
				{#if !current?.sent_at}
					<form action="?/save" method="POST" class="panel stack">
						<h2 class="subheading">{current ? 'Edit draft' : 'New newsletter'}</h2>
						<input type="hidden" name="id" value={current?.id || ''}/>
						<label class="field">Subject<input name="subject" required maxlength="160" value={current?.subject || ''}/></label>
						<label class="field">Plain text message<textarea name="body" rows="12" required maxlength="50000" value={current?.body || ''}></textarea></label>
						<button class="secondary">Save and preview</button>
					</form>
				{/if}
			{/key}
		</div>
	</div>
</div>
