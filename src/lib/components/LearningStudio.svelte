<script>
	import { page } from '$app/state';
	import { refreshAll, goto } from '$app/navigation';
	import { enhance } from '$app/forms';
	export let data;
	export let form;
	$: actor = data.actor;
	$: pending = data.progress.filter(p => p.state === 'pending');
	$: tabs = [
		['courses','Courses'],
		...(actor.instructor ? [['reviews','Instructor reviews · ' + pending.length], ['certifications','Certifications'], ['reports','Reports']] : []),
		...(actor.admin ? [['roles','Roles']] : [])
	];
	let tab = page.url.searchParams.get('tab') || 'courses';
	$: if (!tabs.some(([id]) => id === tab)) tab = 'courses';
	let search = '', filter = '', message = '';
	const matches = (...values) => values.join(' ').toLowerCase().includes(search.trim().toLowerCase());
	function changeTab(id) {
		tab = id;
		const url = new URL(page.url);
		url.searchParams.set('tab',id);
		goto(url, { shallow: true, replace: true, state: page.state }).then(() => refreshAll());
		search = filter = '';
		message = '';
	}
	function submit({ submitter, formElement, cancel }) {
		const warning = submitter?.dataset.confirm;
		if (warning && !confirm(warning)) return cancel();
		return async ({result,update}) => {
			await update({ navigate: false, reset: result.type === 'success' && !formElement.action.endsWith('?/roles') });
			message = result.data?.message || result.data?.error || '';
		};
	}
	$: progress = data.progress.filter(p => !filter || p.course === filter);
	$: certificates = data.certificates.filter(c => !filter || c.course === filter);
</script>
{#snippet scores(p)}
	{#each p.quiz_results as result}
		<p class="muted break-words">Module {result.module} · {result.title || 'Quiz'} · {result.score}% · {result.attempts} {result.attempts === 1 ? 'attempt' : 'attempts'}</p>
	{/each}
	{#if p.score != null}
		<p class="muted">Final quiz · {p.score}% · {p.attempts} {p.attempts === 1 ? 'attempt' : 'attempts'}</p>
	{/if}
{/snippet}
<svelte:head><title>Learning studio | MakerPass</title></svelte:head>
<div class="workspace">
	<div class="row">
		<div>
			<div class="eyebrow">{actor.admin ? 'Administrator' : [actor.creator && 'Content creator',actor.instructor && 'Instructor'].filter(Boolean).join(' · ')}</div>
			<h1 class="heading mt-1">Learning studio</h1>
		</div>
		<div class="flex flex-wrap items-center gap-3">
			<a class="secondary" href="/learning" target="_blank" rel="noreferrer">Member view ↗</a>
			{#if actor.creator}
				<form method="POST" action="?/create"><button class="action">+ New course</button></form>
			{/if}
		</div>
	</div>
	<nav class="flex flex-wrap gap-1 border-b" aria-label="Learning sections">
		{#each tabs as [id,label]}
			<button class="text-sm font-semibold px-3 py-3 border-b-2 {tab === id ? 'border-primary text-gray-950' : 'border-transparent text-gray-500 hover:text-gray-900'}"
				aria-current={tab === id ? 'page' : undefined} on:click={() => changeTab(id)}>{label}</button>
		{/each}
	</nav>
	{#if message}<p role="status" class={form?.error ? 'problem' : 'notice'}>{message}</p>{/if}
	{#if tab === 'courses'}
		<div class="row">
			<div>
				<h2 class="subheading">Course library</h2>
				<p class="muted">{actor.admin ? 'Publish a draft, then assign it under Resources → Machine training.' : actor.creator ? 'Draft your lessons here. An administrator reviews and publishes them.' : 'Review practical assessments and record equivalent training.'}</p>
			</div>
			<input type="search" class="input max-w-xs" placeholder="Find a course" aria-label="Find a course" bind:value={search}/>
		</div>
		<div class="grid md:grid-cols-2 xl:grid-cols-3 gap-5">
			{#each data.courses.filter(c => matches(c.title,c.course)) as c (c.course)}
				{@const editable = actor.admin || (actor.creator && c.author === actor.id && c.status === 'draft')}
				{@const linked = data.machines.filter(m => m.course === c.course)}
				<article class="panel stack">
					<div class="row">
						<span class="tag" class:good={c.status === 'published'}>{c.status}</span>
						{#if actor.admin && c.has_edits}<span class="tag">Unpublished changes</span>{/if}
						<span class="muted">{c.author_name || 'Administrator'}</span>
					</div>
					<h3 class="subheading break-words">{c.title}</h3>
					<p class="muted">{c.practical ? 'Practical approval' : 'Online'} · {c.valid_days ? c.valid_days + ' days' : 'No expiry'}</p>
					{#if c.status !== 'draft'}
						<div class="grid grid-cols-3 gap-2 border-y py-3">
							{#each [[c.enrolled,'Enrolled'],[c.pending,'In review'],[c.certified,'Certified']] as [amount,label]}
								<div><strong class="text-xl">{amount}</strong><p class="text-xs text-gray-600">{label}</p></div>
							{/each}
						</div>
					{/if}
					{#if linked.length}
						<div class="flex flex-wrap gap-2">{#each linked as m}<a class="textlink" href="/resources/{m.resource_id}">{m.name}</a>{/each}</div>
					{/if}
					<div class="row mt-auto">
						{#if editable}
							<a class="secondary" href="{actor.base}/{c.course}">{c.status === 'draft' ? 'Edit draft' : c.status === 'published' ? 'Edit course' : 'Manage course'}</a>
							<form method="POST" action="?/create">
								<button name="source" value={c.course} class="textlink">Duplicate</button>
							</form>
						{:else if c.status === 'published'}<a class="secondary" href="/learning/{c.course}">View course</a>{/if}
					</div>
				</article>
			{:else}<p class="muted">No matching courses.</p>{/each}
		</div>
	{:else if tab === 'reviews'}
		<div class="row">
			<div><h2 class="subheading">Practical assessments</h2><p class="muted">Verify the demonstration in person. Feedback is visible to the learner.</p></div>
			<button class="secondary" on:click={() => refreshAll()}>Refresh queue</button>
		</div>
		{#each pending as p (p.course + ':' + p.member_id)}
			<form method="POST" action="?/review" class="panel stack" {@attach enhance(submit)}>
				<input type="hidden" name="member" value={p.member_id}/>
				<input type="hidden" name="course" value={p.course}/>
				<input type="hidden" name="revision" value={p.revision}/>
				<div class="row"><h3 class="subheading">{p.name} · #{p.member_id}</h3><span class="tag">Awaiting sign-off</span></div>
				<div><strong>{p.title}</strong><p class="muted">{p.done} lessons complete · {p.updated_at} UTC</p>{@render scores(p)}</div>
				{#if p.feedback}<p class="muted">Previous feedback · {p.feedback}</p>{/if}
				{#if p.member_id === actor.id}
					<p class="muted">Another instructor must review your work.</p>
				{:else}
					<label class="field">Feedback (required when returning)<input name="note" maxlength="500"/></label>
					<div class="flex gap-3 flex-wrap">
						<button class="action" name="operation" value="approve" data-confirm="Confirm that {p.name} passed the practical assessment for {p.title}?">Approve &amp; certify</button>
						<button class="secondary" name="operation" value="return">Request more practice</button>
					</div>
				{/if}
			</form>
		{:else}<p class="panel muted">No practical assessments are waiting for review.</p>{/each}
	{:else if tab === 'roles'}
		<section class="panel stack">
			<h2 class="subheading">Learning roles</h2>
			<p class="muted">All members can learn. Creators write their own drafts. Instructors review work and can issue course certifications for verified training. Only dashboard administrators can publish, revoke, assign roles or change machine requirements.</p>
			<input class="input max-w-sm" type="search" placeholder="Find a member" aria-label="Find a member" bind:value={search}/>
			{#each data.people.filter(p => matches(p.name,p.email)) as person (person.id)}
				<form method="POST" action="?/roles" {@attach enhance(submit)} class="row border-t pt-4">
					<input type="hidden" name="member" value={person.id}/>
					<div class="flex-1 min-w-44 break-all"><strong>{person.name}</strong><p class="muted">{person.email}</p>
						{#if !person.enabled}<p class="muted">Roles paused while on hold</p>{/if}
					</div>
					<label class="field"><input name="creator" type="checkbox" checked={!!person.creator}/> Content creator</label>
					<label class="field"><input name="instructor" type="checkbox" checked={!!person.instructor}/> Instructor</label>
					<button class="secondary">Save roles</button>
				</form>
			{:else}<p class="muted">No members found.</p>{/each}
		</section>
	{:else}
		{#if tab === 'certifications'}
			<details class="panel">
				<summary>Record equivalent training</summary>
				<form class="stack mt-4" method="POST" action="?/review" {@attach enhance(submit)}>
					<p class="muted">This issues a full course certificate across all linked machines. For one machine only, ask an administrator to use Mark trained on the resource.</p>
					<div class="grid sm:grid-cols-2 gap-4">
						<label class="field">Member<select name="member" required>
							<option value="">Select a member</option>
							{#each data.people.filter(p => p.id !== actor.id) as person}<option value={person.id}>{person.name} · #{person.id}</option>{/each}
						</select></label>
						<label class="field">Course<select name="course" required>
							<option value="">Select a course</option>
							{#each data.courses.filter(c => c.status === 'published') as c}<option value={c.course}>{c.title}</option>{/each}
						</select></label>
					</div>
					<label class="field">Evidence or instructor reference<input name="note" maxlength="500" required/></label>
					<div><button class="action" name="operation" value="manual" data-confirm="Issue a certificate based on verified equivalent training?">Issue certificate</button></div>
				</form>
			</details>
		{/if}
		<section class="panel stack">
			<div class="row"><h2 class="subheading">{tab === 'reports' ? 'Learner progress' : 'Certification register'}</h2>
				<select class="input max-w-sm" bind:value={filter} aria-label="Filter by course">
					<option value="">All courses</option>{#each data.courses as c}<option value={c.course}>{c.title}</option>{/each}
				</select>
			</div>
			{#if tab === 'reports'}
				<div class="flex flex-wrap gap-6">
					{#each [[progress.length,'Enrollments'],[progress.filter(p => p.state === 'pending').length,'Awaiting review'],[certificates.filter(c => c.validity === 'Valid').length,'Current certificates'],[certificates.filter(c => c.validity === 'Expired').length,'Expired']] as [value,label]}
						<div><div class="text-2xl font-bold">{value}</div><div class="muted">{label}</div></div>
					{/each}
				</div>
			{/if}
			<input class="input max-w-sm" type="search" placeholder="Search by member or course" aria-label="Search records" bind:value={search}/>
			{#each (tab === 'reports' ? progress : certificates).filter(p => matches(p.name,p.title,p.certificate || '')) as p (p.course + ':' + p.member_id)}
				<div class="row border-t pt-4">
					<div class="min-w-0 break-words">
						<strong>{p.name} · #{p.member_id}</strong><p>{p.title}</p>
						{#if tab === 'reports'}
							<p class="muted">{p.done}/{p.total} lessons · {p.updated_at} UTC</p>
							{@render scores(p)}
						{:else}
							<p class="muted">{p.issuer || 'Imported'} · {p.completed_at} UTC · {p.expires_at ? 'Expires '+p.expires_at+' UTC' : 'No expiry'}</p>
							<small class="text-gray-500 break-all">{p.certificate}</small>
						{/if}
					</div>
					<span class="tag" class:good={p.validity === 'Valid'}>{tab === 'reports' && p.state !== 'certified' ? p.state : p.validity}</span>
					{#if tab === 'certifications' && actor.admin && p.validity === 'Valid'}
						<details><summary class="text-sm text-red-800">Revoke</summary>
							<form method="POST" action="?/review" {@attach enhance(submit)} class="stack mt-2">
								<input type="hidden" name="member" value={p.member_id}/><input type="hidden" name="course" value={p.course}/>
								<input type="hidden" name="certificate" value={p.certificate}/>
								<label class="field">Reason<input name="note" required maxlength="500"/></label>
								<button class="caution" data-confirm="Revoke this certificate for all linked machines?" name="operation" value="revoke">Revoke certificate</button>
							</form>
						</details>
					{/if}
				</div>
			{:else}<p class="muted">No matching records.</p>{/each}
		</section>
	{/if}
</div>
