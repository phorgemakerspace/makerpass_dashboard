<script>
	import { enhance } from '$app/forms';
	import LessonContent from './LessonContent.svelte';
	let { data, form } = $props();
	const course = $derived(data.course);
	const draft = $derived(course.status === 'draft');
	let outline = $state(structuredClone(data.course.content));
	let title = $state(data.course.title);
	let summary = $state(data.course.summary);
	let passing = $state(data.course.passing);
	let days = $state(data.course.valid_days);
	let practical = $state(!!data.course.practical);
	let preview = $state(false), saving = $state(false);
	const blankLesson = () => ({ title:'', body:'', media:'link', url:'' });

	function move(items, index, delta) {
		if (delta === 0 && !confirm('Remove this item from the draft?')) return;
		const item = items.splice(index,1)[0];
		if (delta) items.splice(index+delta,0,item);
	}
	function save({submitter,cancel}) {
		const warning = submitter?.dataset.confirm;
		if (warning && !confirm(warning)) return cancel();
		saving = true;
		return async ({update}) => {
			await update({reset:false});
			saving = false;
		};
	}
</script>
<svelte:head><title>{course.title} | Course builder</title></svelte:head>

<div class="workspace">
	<a class="textlink" href={data.actor.base}>← Learning studio</a>
	<div class="row">
		<div><div class="eyebrow">{course.status} · {course.course}</div>
			<h1 class="heading mt-1">{draft ? 'Course builder' : course.title}</h1>
		</div>
		{#if draft}
			<button class="secondary" onclick={() => preview = !preview}>{preview ? 'Back to editor' : 'Preview course'}</button>
		{:else}
			<form method="POST" action="{data.actor.base}?/create">
				<button class="secondary" name="source" value={course.course}>Duplicate as draft</button>
			</form>
		{/if}
	</div>
	{#if form?.error}<p role="alert" class="problem">{form.error}</p>{/if}
	{#if form?.message}<p role="status" class="notice">{form.message}</p>{/if}
	<form method="POST" action="?/save" use:enhance={save} class="stack">
		<input type="hidden" name="revision" value={course.revision}/>
		<input type="hidden" name="content" value={JSON.stringify(outline)}/>
		{#if draft}
			<div class="grid lg:grid-cols-[minmax(0,1fr)_20rem] gap-5 items-start" class:hidden={preview}>
				<div class="stack">
					<section class="panel stack">
						<h2 class="subheading">Course details</h2>
						<label class="field">Course title<input name="title" required maxlength="140" bind:value={title}/></label>
						<label class="field">Description<textarea name="summary" rows="3" maxlength="1200" bind:value={summary} placeholder="What will members learn?"></textarea></label>
					</section>
					{#each outline.modules as m, i (m)}
						<section class="panel stack">
							<div class="row"><h2 class="subheading">Module {i+1}</h2>
								<div class="flex gap-3">
									{#if i}<button type="button" class="textlink" onclick={() => move(outline.modules,i,-1)}>Move up</button>{/if}
									{#if i+1 < outline.modules.length}<button type="button" class="textlink" onclick={() => move(outline.modules,i,1)}>Move down</button>{/if}
									<button type="button" class="textlink text-red-800" onclick={() => move(outline.modules,i,0)}>Remove module</button>
								</div>
							</div>
							<label class="field">Module title<input maxlength="140" bind:value={m.title}/></label>
							{#each m.lessons as lesson, j (lesson)}
								<div class="stack border-t pt-4">
									<div class="row"><span class="eyebrow">Lesson {i+1}.{j+1}</span>
										<div class="flex gap-3">
											{#if j}<button class="textlink" type="button" onclick={() => move(m.lessons,j,-1)}>Move up</button>{/if}
											{#if j+1 < m.lessons.length}<button class="textlink" type="button" onclick={() => move(m.lessons,j,1)}>Move down</button>{/if}
											<button class="textlink text-red-800" type="button" onclick={() => move(m.lessons,j,0)}>Remove lesson</button>
										</div>
									</div>
									<label class="field">Lesson title<input maxlength="140" bind:value={lesson.title}/></label>
									<label class="field">Lesson text<textarea rows="5" maxlength="30000" bind:value={lesson.body}></textarea></label>
									<div class="grid sm:grid-cols-[9rem_minmax(0,1fr)] gap-3">
										<label class="field">Resource<select bind:value={lesson.media}>
											<option value="link">Link</option><option value="image">Image</option>
											<option value="video">Video</option><option value="document">Document</option>
										</select></label>
										<label class="field">HTTPS URL (optional)<input type="url" maxlength="1500" bind:value={lesson.url} placeholder="https://"/></label>
									</div>
								</div>
							{/each}
							<div><button class="secondary" type="button" onclick={() => m.lessons = [...m.lessons,blankLesson()]}>+ Add lesson</button></div>
						</section>
					{/each}
					<button class="secondary" type="button" onclick={() => outline.modules = [...outline.modules,{title:'',lessons:[blankLesson()]}]}>+ Add module</button>
					<section class="panel stack">
						<h2 class="subheading">Final quiz</h2>
						<p class="muted">Optional. Select one correct answer per question. Members can retry until they pass.</p>
						{#each outline.quiz as q, i (q)}
							<fieldset class="border-t pt-3 space-y-3 min-w-0">
								<div class="row"><strong>Question {i+1}</strong><button class="textlink text-red-800" type="button" onclick={() => move(outline.quiz,i,0)}>Remove question</button></div>
								<label class="field">Question text<input maxlength="1000" bind:value={q.prompt}/></label>
								{#each q.choices as choice, j}
									<div class="flex items-center gap-3">
										<input type="radio" aria-label="Correct answer {j+1}" name="correct-{i}" checked={q.correct === j} onchange={() => q.correct = j}/>
										<input class="input" aria-label="Answer {j+1}" maxlength="500" bind:value={q.choices[j]} placeholder="Answer {j+1}"/>
									</div>
								{/each}
								<div class="flex flex-wrap gap-3">
									{#if q.choices.length < 6}<button type="button" class="textlink" onclick={() => q.choices = [...q.choices,'']}>+ Add answer</button>{/if}
									{#if q.choices.length > 2}<button type="button" class="textlink" onclick={() => {q.choices = q.choices.slice(0,-1); q.correct = Math.min(q.correct,q.choices.length-1);}}>Remove last answer</button>{/if}
								</div>
							</fieldset>
						{/each}
						<div><button type="button" class="secondary" onclick={() => outline.quiz = [...outline.quiz,{prompt:'',choices:['',''],correct:0}]}>+ Add question</button></div>
					</section>
				</div>
				<aside class="panel stack lg:sticky lg:top-5">
					<h2 class="subheading">Certification</h2>
					<label class="field">Quiz pass mark (%)<input type="number" required name="passing" min="1" max="100" bind:value={passing}/></label>
					<label class="field">Valid for (days)<input type="number" required name="days" min="0" max="3650" bind:value={days}/></label>
					<p class="muted">Use 0 for no expiry. After expiry members must retrain.</p>
					<label class="field"><input type="checkbox" name="practical" bind:checked={practical}/> Require instructor approval</label>
					<p class="muted">{data.actor.admin ? 'Publishing locks this version. Duplicate it to revise the course later.' : 'Save your draft for an administrator to review and publish.'}</p>
					<div class="stack border-t pt-4">
						<button class="secondary" name="operation" value="save" disabled={saving}>Save draft</button>
						{#if data.actor.admin}
							<button class="action" name="operation" value="publish" disabled={saving} data-confirm="Publish this course to all members and lock this version?">Publish course</button>
						{/if}
					</div>
				</aside>
			</div>
		{/if}
		{#if preview || !draft}
			{#if !draft}
				<div class="panel stack">
					<div class="row">
						<h2 class="subheading">Certification rules</h2>
						<button class="secondary" name="operation" value={course.status === 'published' ? 'archive' : 'restore'} data-confirm="Change availability for all members? Existing certifications are preserved.">{course.status === 'published' ? 'Archive course' : 'Restore course'}</button>
					</div>
					<p>{course.practical ? 'Instructor approval' : 'Online completion'} · {course.valid_days ? course.valid_days+' days' : 'No expiry'}{outline.quiz.length ? ' · '+course.passing+'% to pass' : ''}</p>
					<p class="muted">Published versions are locked to preserve the meaning of existing certificates. Duplicate this course to create a new version, then update its machine requirements.</p>
				</div>
			{/if}
			<section class="panel stack">
				<h2 class="text-2xl font-bold break-words">{title}</h2>
				<p class="muted break-words">{summary}</p>
				{#each outline.modules as m,i}
					<h2 class="eyebrow border-t pt-4 break-words">Module {i+1} · {m.title}</h2>
					{#each m.lessons as lesson}<LessonContent {lesson}/>{/each}
				{/each}
				{#each outline.quiz as q,i}
					<strong class="border-t pt-4 break-words">Question {i+1} · {q.prompt}</strong>
					{#each q.choices as choice,j}<span class="break-words">{choice}{j === q.correct ? ' ✓' : ''}</span>{/each}
				{/each}
			</section>
		{/if}
	</form>
</div>
