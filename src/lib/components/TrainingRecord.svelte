<script>
	import { enhance } from '$app/forms';
	export let record;
	export let member;

	function confirmTraining({ submitter, cancel }) {
		const approve = submitter?.value === 'approve';
		const verb = approve ? 'Verify training for' : 'Remove the staff approval for';
		if (!confirm(verb + ' ' + member.name + ' on ' + record.machine + ' · ' + record.title + '?')) cancel();
	}
</script>

<div class="stack">
	<div class="row">
		<div class="min-w-0 break-words">
			<p class="font-medium">{record.title}</p>
			<p class="muted">{record.course}</p>
		</div>
		<span class="tag" class:good={record.trained}>{record.completed_at ? 'Certified' : record.signed_at ? 'Staff verified' : 'Training required'}</span>
	</div>
	{#if record.completed_at}<p class="muted">Course completed · {record.completed_at} UTC</p>{/if}
	{#if record.signed_at}<p class="muted break-words">Verified by staff · {record.signed_at} UTC {record.note}</p>{/if}
	{#if record.expires_at}<p class="muted">Expires {record.expires_at} UTC</p>{/if}
	{#if !member.archived_at && (!record.completed_at || record.signoff_id)}
		<form method="POST" action="?/training" {@attach enhance(confirmTraining)} class="flex flex-wrap gap-2 items-end">
			<input type="hidden" name="member" value={member.id} />
			<input type="hidden" name="machine" value={record.machine_key} />
			<input type="hidden" name="requirement" value={record.requirement_id} />
			{#if record.signoff_id}
				<input type="hidden" name="signoff" value={record.signoff_id}/>
				<button class="caution" name="operation" value="revoke">Remove staff approval</button>
			{:else}
				<label class="field flex-1 min-w-40">Verification note (optional)
					<input name="note" maxlength="300" placeholder="Instructor or training date"/>
				</label>
				<button class="action" name="operation" value="approve">Mark trained</button>
			{/if}
		</form>
	{/if}
</div>
