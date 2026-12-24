<script>
	import { enhance } from '$app/forms';
	import TrainingRecord from './TrainingRecord.svelte';
	export let training;
	export let preview;
	let selected = training.members[0]?.id;
	$: member = training.members.find(m => m.id === selected);
</script>

<section class="panel stack mb-6">
	<div class="row">
		<h2 class="subheading">Machine training</h2>
		<span class="tag">{training.requirements.length ? (training.manual ? 'Required for QR jobs' : training.qr ? 'Required for QR access' : 'Required for RFID') : 'No training required'}</span>
	</div>
	<div class="grid lg:grid-cols-2 gap-6">
		<div class="stack">
			<p class="muted">Members need every listed course {training.manual ? 'to log a job' : 'plus their usual access permissions'}. Staff can verify equivalent training for this machine.</p>
			{#each training.requirements as requirement (requirement.id)}
				<div class="row border-t pt-3">
					<div class="min-w-0 break-words">
						<strong>{requirement.title}</strong><p class="muted">{requirement.course}</p>
					</div>
					<form method="POST" action="?/requirement" on:submit={e => !confirm('Stop requiring this course for everyone on this machine? Its manual approvals will be cleared. LMS history remains.') && e.preventDefault()}>
						<input type="hidden" name="requirement" value={requirement.id}/>
						<button class="caution" name="operation" value="remove">Remove requirement</button>
					</form>
				</div>
			{/each}
			<details class="border-t pt-3">
				<summary class="cursor-pointer text-sm font-semibold">+ Require a course</summary>
				<form class="stack mt-3" method="POST" action="?/requirement" on:submit={e => !confirm('Require this course immediately for everyone on this machine?') && e.preventDefault()}>
					<input type="hidden" name="catalog" value="yes"/>
					<label class="field">Published course
						<select name="course" required>
							<option value="">Choose a course</option>
							{#each training.courses as c}<option value={c.course}>{c.title} · {c.course}</option>{/each}
						</select>
					</label>
					<p class="muted">Only published courses are listed. <a class="textlink" href="/training">Manage learning</a></p>
					<button class="action" name="operation" value="add">Require course</button>
				</form>
			</details>
		</div>
		<div class="stack lg:border-l lg:pl-6">
			{#if training.members.length}
				<label class="field">{training.manual ? 'Member' : 'Assigned member'}
					<select bind:value={selected}>
						{#each training.members as person}<option value={person.id}>{person.name} · {person.email}</option>{/each}
					</select>
				</label>
				{#if member}
					{#each training.records.filter(r => r.member_id === selected) as record (record.requirement_id)}
						{#key selected}<TrainingRecord {record} {member}/>{/key}
					{/each}
					<form method="POST" action="?/training" use:enhance={() => async ({ update }) => update({ reset: false })} class="row pt-3 border-t">
						<input type="hidden" name="member" value={member.id}/>
						<button class="secondary" name="operation" value="preview">{training.manual ? 'Check job logging' : training.qr ? 'Check QR eligibility' : 'Check RFID access'}</button>
						<a class="textlink" href="/users/{member.id}">Member profile →</a>
					</form>
					{#if preview?.member === selected}
						<div role="status" class={preview.granted ? 'notice' : 'problem'}>{member.name} · {preview.decision}</div>
					{/if}
					<p class="muted">Preview only. No scan is logged and the machine stays off.</p>
				{/if}
			{:else}
				<p class="muted">{#if training.manual}Add a <a class="textlink" href="/users">member</a> to record training.{:else}Assign this machine in a <a class="textlink" href="/users">member profile</a> to check RFID access or record training.{/if}</p>
			{/if}
		</div>
	</div>
</section>
