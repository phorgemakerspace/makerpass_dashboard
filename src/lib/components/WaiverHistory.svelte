<script>
	function printCopy(event) {
		const copy = event.currentTarget.closest('details');
		copy.classList.add('printing-waiver');
		try { window.print(); } finally { copy.classList.remove('printing-waiver'); }
	}
	export let records;
	export let memberId = null;
</script>
{#each records as record}
	<details class="pt-3 border-t">
		<summary class="cursor-pointer text-sm font-medium break-words">{record.title} · v{record.revision}
			<span class="tag" class:good={!record.voided_at}>{record.voided_at ? 'Voided' : record.method}</span>
		</summary>
		<div class="stack mt-4">
			<p class="muted">Signed by {record.signer} · {record.signed_on}<br/>Recorded {record.recorded_at} UTC</p>
			{#if record.statement}
				<p class="text-sm break-words">{record.statement}<br/>{record.account_email} · Record #{record.id}</p>
				<button class="secondary print:hidden" on:click={printCopy}>Print signed copy</button>
			{/if}
			{#if record.reference}<p class="muted break-words">{record.reference}</p>{/if}
			{#if record.file_type}<a class="textlink" href="/users/{memberId}/waiver/{record.id}" download>Download signed {record.file_type.toUpperCase()}</a>{/if}
			<p class="whitespace-pre-wrap break-words text-sm">{record.body}</p>
			{#if memberId && !record.voided_at}
				<form class="print:hidden" method="POST" action="?/voidWaiver" on:submit={e => !confirm('Void this record? A required waiver may block access again.') && e.preventDefault()}>
					<button class="caution" name="record" value={record.id}>Void completion</button>
				</form>
			{/if}
		</div>
	</details>
{/each}
