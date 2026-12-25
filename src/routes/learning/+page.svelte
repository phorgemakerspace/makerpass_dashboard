<script>
	export let data;
	let filter = 'All courses';
	$: courses = data.courses.map(c => {
		const machines = data.requirements.filter(r => r.course === c.course && !r.trained).map(r => r.machine);
		const certificate = data.training.find(t => t.course === c.course);
		const status = certificate?.validity === 'Valid' ? 'Certified' :
			c.state === 'pending' ? 'In review' : c.state === 'returned' ? 'More practice' :
			c.state === 'studying' ? 'In progress' : certificate?.validity || 'Not started';
		return { ...c, machines, status, certificate };
	}).sort((a,b) => b.machines.length-a.machines.length);
	$: missing = data.requirements.filter(r => !r.trained && !courses.some(c => c.course === r.course));
	$: shown = courses.filter(c => filter === 'All courses' || (filter === 'Required' && c.machines.length) ||
		(filter === 'In progress' && ['In progress','More practice','In review'].includes(c.status)) ||
		(filter === 'Certified' && c.status === 'Certified'));
</script>

<svelte:head><title>Learning | MakerPass</title></svelte:head>
<div class="workspace">
	<div class="row">
		<div><p class="eyebrow">{data.name}</p><h1 class="heading mt-1">My learning</h1></div>
		{#if data.roles.creator || data.roles.instructor}<a class="secondary" href="/learning/studio">Learning studio →</a>{/if}
	</div>
	{#if missing.length}
		<p class="panel muted">Contact staff for {missing.map(r => r.title+' ('+r.machine+')').join(', ')}.</p>
	{/if}
	<div class="flex gap-2 flex-wrap">
		{#each ['All courses','Required','In progress','Certified'] as label}
			<button aria-pressed={filter === label} class={label === filter ? 'action' : 'secondary'} on:click={() => filter=label}>{label}</button>
		{/each}
	</div>
	<div class="grid md:grid-cols-2 xl:grid-cols-3 gap-5">
		{#each shown as c}
			<article class="panel stack">
				<div class="row"><span class="tag" class:good={c.status === 'Certified'}>{c.status}</span>
					{#if c.machines.length}<span class="text-xs font-semibold text-amber-800">Required</span>{/if}
				</div>
				<h2 class="text-xl font-bold break-words">{c.title}</h2>
				{#if c.machines.length}<p class="text-sm font-medium break-words">Required for {c.machines.join(', ')}</p>{/if}
				<p class="muted break-words">{c.summary}</p>
				<div class="mt-auto stack">
					<p class="muted">{c.modules} {c.modules === 1 ? 'module' : 'modules'} · {c.total} {c.total === 1 ? 'lesson' : 'lessons'}
						{#if c.module_quizzes} · {c.module_quizzes} module {c.module_quizzes === 1 ? 'quiz' : 'quizzes'}{/if}
						{c.questions ? ' · Final quiz' : ''} · {c.practical ? 'Instructor sign-off' : 'Online'}</p>
					{#if c.state === 'studying'}
						{@const steps = c.total + c.module_quizzes + (c.questions ? 1 : 0)}
						{@const completed = c.done + c.passed_modules}
						<div class="flex items-center gap-3">
							<progress class="flex-1 min-w-0 h-2 accent-[var(--primary-color)]" aria-label="Lessons and quizzes completed" value={completed} max={steps}></progress>
							<span class="text-xs text-gray-600">{completed} / {steps} steps</span>
						</div>
					{/if}
					<a class={c.status === 'Certified' ? 'secondary' : 'action'} href="/learning/{c.course}">
						{c.status === 'Certified' ? 'View certificate' : c.status === 'In review' ? 'Check status' : c.status === 'More practice' ? 'View feedback' :
							c.state === 'studying' ? (c.done === c.total ? 'Continue to quiz' : 'Continue learning') : 'View course'}
					</a>
				</div>
			</article>
		{:else}<p class="muted">No courses in this view.</p>{/each}
	</div>
	{#if data.training.length}
		<section class="panel stack">
			<h2 class="subheading">My certifications</h2>
			{#each data.training as c}
				<div class="row border-t pt-3">
					<div><strong>{c.title}</strong>
						<p class="muted">Earned {c.completed_at} UTC · {c.expires_at ? 'Expires '+c.expires_at+' UTC' : 'No expiry'}</p>
					</div>
					<span class="tag" class:good={c.validity === 'Valid'}>{c.validity}</span>
					{#if c.validity === 'Valid' && c.expires_at && Date.parse(c.expires_at.replace(' ','T')+'Z') - Date.now() <= 30*86400000}
						<span class="text-sm text-amber-800 font-medium">Expires within 30 days</span>
					{/if}
				</div>
			{/each}
		</section>
	{/if}
</div>
