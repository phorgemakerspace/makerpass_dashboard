<script>
	import { deserialize, enhance } from '$app/forms';
	import { beforeNavigate } from '$app/navigation';
	import { tick, untrack } from 'svelte';
	import { blankLesson, blankModule, lessonBlocks, limits, moduleQuiz, publishingIssues, questionCount, quizId } from '../course-content.js';
	import { uploadCourseFile } from '../course-upload.js';
	import ItemActions from './ItemActions.svelte';
	import LessonEditor from './LessonEditor.svelte';
	import QuizEditor from './QuizEditor.svelte';
	import CoursePlayer from './CoursePlayer.svelte';

	let { data, form } = $props();
	// The route keys this component by course and revision. Draft saves keep the
	// current editor mounted, including focus and edits made during a request.
	const course = untrack(() => data.course);
	const live = course.status === 'published';
	const editable = course.status !== 'archived';
	let hasEdits = $state(course.hasEdits);
	let recertify = $state(!!course.recertify);
	let uploading = $state.raw(null), percent = $state(0), uploadError = $state('');
	const publishWarning = $derived(!live ? 'Publish this course to all members?' : recertify
		? 'Publish and require recertification? Current certificates and machine sign-offs for this course will expire immediately. Unfinished training and pending reviews will restart. This can block door and machine access.'
		: 'Publish changes to all members? Current certificates and machine sign-offs will stay valid.');
	const initial = structuredClone(course.content);
	if (editable) {
		for (const m of initial.modules) {
			m.lessons = m.lessons.map(l => ({ title: l.title, blocks: lessonBlocks(l) }));
		}
	}
	let outline = $state(initial);
	let title = $state(course.title);
	let summary = $state(course.summary);
	let passing = $state(course.passing);
	let days = $state(course.valid_days);
	let practical = $state(!!course.practical);
	let revision = $state(course.revision);
	let preview = $state(false);
	let menuOpen = $state(false);
	let active = $state.raw('details');
	let saveButton = $state(), editor = $state();
	let saving = $state(false), publishing = $state(false);
	let failure = $state(''), failedSnapshot = $state('');
	const modules = $derived(outline.modules);
	const total = $derived(modules.reduce((sum, m) => sum + m.lessons.length, 0));
	const questions = $derived(questionCount(outline));
	const current = $derived(modules.find(m => m === active || m.quiz === active || m.lessons.includes(active)));
	const moduleIndex = $derived(modules.indexOf(current));
	const lessonIndex = $derived(current?.lessons.indexOf(active) ?? -1);
	const content = $derived(JSON.stringify(outline));
	const issues = $derived.by(() => {
		const list = publishingIssues(outline);
		if (content.length > limits.characters)
			list.unshift({ target: 'details', where: 'Course', message: 'Reduce the course to under 500,000 characters.' });
		if (!title.trim()) list.unshift({ target: 'details', where: 'Course', message: 'Enter a course title.' });
		if (!Number.isInteger(days) || days < 0 || days > 3650)
			list.unshift({ target: 'details', where: 'Certification', message: 'Enter a validity of 0–3650 days.' });
		if (!Number.isInteger(passing) || passing < 1 || passing > 100)
			list.unshift({ target: 'quiz', where: 'Final quiz', message: 'Enter a pass mark of 1–100%.' });
		return list;
	});
	const snapshot = $derived(JSON.stringify([title, summary, passing, days, practical, recertify]) + content);
	let saved = $state(untrack(() => snapshot));
	const dirty = $derived(editable && saved !== snapshot);

	$effect(() => {
		if (saving || uploading) return;
		if (failedSnapshot && snapshot !== failedSnapshot) {
			failure = failedSnapshot = '';
		}
		if (!dirty || snapshot === failedSnapshot) return;
		const timer = setTimeout(() => saveButton.click(), 3000);
		return () => clearTimeout(timer);
	});

	beforeNavigate(({ cancel, willUnload }) => {
		if ((dirty || uploading) && (willUnload || !confirm('Leave the editor and discard unsaved changes or uploads?'))) cancel();
		else if (uploading) uploading.controller.abort();
	});

	async function sendPart(form, signal) {
		const response = await fetch('?/upload', {
			method: 'POST', body: form, signal,
			headers: { accept: 'application/json', 'x-sveltekit-action': 'true' }
		});
		if (response.status === 413) throw new Error('The server rejected this upload. Check the request size limit.');
		return deserialize(await response.text());
	}

	async function upload(block, file) {
		if (!file || uploading) return;
		const controller = new AbortController();
		uploadError = '';
		percent = 0;
		uploading = { name: file.name, controller };
		try {
			const id = await uploadCourseFile(block.type, file, part => sendPart(part, controller.signal), n => percent = n);
			if (!controller.signal.aborted) {
				block.file = id;
				block.filename = file.name;
				block.url = '';
			}
		} catch (err) {
			if (!controller.signal.aborted) uploadError = err.message || 'Upload failed. Please retry.';
		} finally {
			uploading = null;
		}
	}

	function shortcut(event) {
		if (editable && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
			event.preventDefault();
			saveButton.click();
		}
	}

	async function select(target) {
		active = target;
		menuOpen = false;
		await tick();
		editor?.focus({ preventScroll: true });
		editor?.scrollIntoView({ block: 'start' });
	}

	function addModule() {
		outline.modules.push(blankModule());
		select(modules.at(-1));
	}

	function addLesson(m) {
		m.lessons.push(blankLesson());
		select(m.lessons.at(-1));
	}

	function openQuiz(m) {
		if (!m.quiz) m.quiz = moduleQuiz(passing || 80);
		select(m.quiz);
	}

	function removeQuiz(m) {
		if (m.quiz.questions.length && !confirm('Remove this module quiz and all of its questions?')) return;
		delete m.quiz;
		select(m);
	}

	function prepareModuleCopy(copy) {
		if (copy.quiz) copy.quiz.id = quizId();
	}

	function moveQuestion(index, destination) {
		const source = current?.quiz?.questions ?? outline.quiz;
		const [question] = source.splice(index, 1);
		const target = modules[destination];
		if (target) {
			if (!target.quiz) target.quiz = moduleQuiz(passing || 80, []);
			target.quiz.questions.push(question);
			select(target.quiz);
		} else {
			outline.quiz.push(question);
			select('quiz');
		}
	}

	function transfer(index) {
		if (moduleIndex === index) return;
		current.lessons.splice(lessonIndex, 1);
		modules[index].lessons.push(active);
	}

	function save({ submitter, cancel }) {
		if (saving || uploading) return cancel();
		const publish = ['publish','update'].includes(submitter.value);
		const savingDraft = ['save','revise'].includes(submitter.value);
		if ((savingDraft || publish) && (!title.trim() || content.length > limits.characters)) {
			failure = !title.trim() ? 'Enter a course title in Course details to save.' : 'Reduce the course to under 500,000 characters to save.';
			failedSnapshot = snapshot;
			return cancel();
		}
		if (publish && issues.length) {
			preview = false;
			select('review');
			return cancel();
		}
		if (submitter.dataset.confirm && !confirm(submitter.dataset.confirm)) return cancel();
		const submitted = snapshot;
		saving = true;
		publishing = !savingDraft;
		failure = '';
		return async ({ result, update }) => {
			try {
				if (result.type !== 'success') {
					failure = result.data?.error || 'Could not save. Check your connection and sign-in, then retry.';
					failedSnapshot = submitted;
					return;
				}
				saved = submitted;
				failedSnapshot = '';
				if (savingDraft) {
					revision = result.data.revision;
					hasEdits = live;
				} else await update({ reset: false });
			} finally {
				saving = publishing = false;
			}
		};
	}
</script>

<svelte:window onkeydown={shortcut}/>
<svelte:head><title>{title} | Course builder</title></svelte:head>

<div class="workspace">
	<div class="row">
		<a class="textlink" href={data.actor.base}>← Learning studio</a>
		<span class="text-xs text-gray-500 font-mono">{course.course}</span>
	</div>
	<div class:sticky={!preview && editable} class="top-0 z-10 bg-gray-50 py-3 border-b">
		<div class="row">
			<div class="min-w-0 flex-1 basis-56">
				<div class="flex gap-2 items-center">
					<span class="tag" class:good={course.status === 'published'}>{course.status}</span>
					{#if editable}
						<span role="status" class="muted">{saving ? 'Saving…' : dirty ? 'Unsaved changes' : live ? (hasEdits ? 'Unpublished changes saved' : 'Up to date') : 'Draft saved'}</span>
					{/if}
				</div>
				<h1 class="text-xl sm:text-2xl font-bold tracking-tight truncate mt-1">{title || 'Untitled course'}</h1>
			</div>
			{#if !editable}
				<form method="POST" action="{data.actor.base}?/create">
					<button class="secondary" name="source" value={course.course}>Duplicate as draft</button>
				</form>
			{/if}
			<form method="POST" action="?/save" id="course-save" {@attach enhance(save)} class="controls flex items-center gap-2 flex-wrap">
				<input type="hidden" name="revision" value={revision}/>
				{#if editable}
					<input type="hidden" name="title" value={title}/>
					<input type="hidden" name="summary" value={summary}/>
					<input type="hidden" name="content" value={content}/>
					<input type="hidden" name="passing" value={passing ?? ''}/>
					<input type="hidden" name="days" value={days ?? ''}/>
					{#if practical}<input type="hidden" name="practical" value="on"/>{/if}
					<button class="secondary" type="button" disabled={!!uploading} onclick={() => { preview = !preview; menuOpen = false; window.scrollTo(0,0); }}>{preview ? 'Back to editor' : 'Preview course'}</button>
					<button class="secondary" bind:this={saveButton} name="operation" value={live ? 'revise' : 'save'} disabled={saving || !!uploading || (live && !dirty)}>Save draft</button>
					{#if data.actor.admin}
						<button class="action" name="operation" value={live ? 'update' : 'publish'} disabled={saving || !!uploading || (live && !dirty && !hasEdits)} data-confirm={publishWarning}>{live ? 'Publish changes' : 'Publish course'}</button>
					{/if}
				{:else}
					<button class="secondary" name="operation" value="restore" disabled={saving}
						data-confirm="Make this course available to all members again?">Restore course</button>
				{/if}
			</form>
		</div>
		{#if live}
			<div class="flex flex-wrap items-baseline gap-x-4 gap-y-1 mt-2 text-sm">
				<label class="font-semibold"><input type="checkbox" form="course-save" name="recertify" bind:checked={recertify} disabled={publishing}/> Require recertification</label>
				{#if recertify}
					<span class="text-red-800">Publishing expires certificates and machine sign-offs and restarts unfinished training.</span>
				{:else}
					<span class="muted">Members keep their certificates and machine sign-offs. Learners still studying must complete new or changed quizzes.</span>
				{/if}
			</div>
		{/if}
		{#if uploading}
			<div class="row mt-2 text-sm">
				<span class="truncate flex-1" role="status">Uploading {uploading.name} · {percent}%</span>
				<progress value={percent} max="100" aria-label="Upload progress"></progress>
				<button class="textlink" onclick={() => uploading.controller.abort()}>Cancel upload</button>
			</div>
		{:else if uploadError}
			<div class="problem row mt-2" role="alert">{uploadError}<button class="textlink" onclick={() => uploadError = ''}>Dismiss</button></div>
		{/if}
		{#if failure || form?.error}<p role="alert" class="problem mt-2">{failure || form.error}</p>{/if}
	</div>
	{#if form?.message}<p role="status" class="notice">{form.message}</p>{/if}
	{#if preview || !editable}
		{#if !editable}
			<p class="muted text-center">Restore this archived course to edit it, or duplicate it as a new draft.</p>
		{/if}
		<CoursePlayer preview course={{content: outline, title, summary, practical, valid_days: days, passing}}/>
	{:else}
		<div class="grid lg:grid-cols-[18rem_minmax(0,1fr)] gap-5 items-start" inert={publishing || !!uploading}>
			<button class="secondary lg:hidden" type="button" aria-expanded={menuOpen} onclick={() => menuOpen = !menuOpen}>
				{menuOpen ? 'Hide outline' : 'Course outline'} · {total} {total === 1 ? 'lesson' : 'lessons'}
			</button>
			<nav class="panel !p-3 lg:sticky lg:top-32 lg:max-h-[calc(100vh-9rem)] overflow-auto {menuOpen ? '' : 'hidden lg:block'}" aria-label="Course outline">
				<div class="row px-2 pt-1 pb-3"><h2 class="eyebrow">Course outline</h2><span class="text-xs text-gray-500">{total} / {limits.lessons} lessons</span></div>
				<button class="entry" class:selected={active === 'details'} onclick={() => select('details')}>Course details</button>
				{#each modules as m,i (m)}
					<div class="border-t py-2">
						<button class="entry" class:selected={active === m} onclick={() => select(m)}>
							<span class="eyebrow">{i+1}</span><span>{m.title || 'Untitled module'}</span>
						</button>
						{#each m.lessons as lesson,j (lesson)}
							<button class="entry pl-6 font-normal" class:selected={active === lesson} onclick={() => select(lesson)}>
								<span class="text-xs text-gray-500 mt-0.5">{i+1}.{j+1}</span><span>{lesson.title || 'Untitled lesson'}</span>
							</button>
						{/each}
						<button class="entry pl-6 text-gray-600" disabled={total >= limits.lessons} onclick={() => addLesson(m)}>+ Add lesson</button>
						<button class="entry pl-6 justify-between" class:selected={active === m.quiz}
							disabled={!m.quiz && questions >= limits.questions} onclick={() => openQuiz(m)}>
							{#if m.quiz}
								<span>{m.quiz.title || 'Module '+(i+1)+' quiz'}</span><span class="tag">{m.quiz.questions.length}</span>
							{:else}<span class="text-gray-600">+ Add module quiz</span>{/if}
						</button>
					</div>
				{/each}
				<button class="entry border-t" disabled={modules.length >= limits.modules || total >= limits.lessons} onclick={addModule}>+ Add module</button>
				<button class="entry justify-between border-t" class:selected={active === 'quiz'} onclick={() => select('quiz')}>Final quiz <span class="tag">{outline.quiz.length}</span></button>
				<button class="entry justify-between" class:selected={active === 'review'} onclick={() => select('review')}>Review course
					<span class="tag" class:good={!issues.length}>{issues.length || 'Ready'}</span>
				</button>
			</nav>
			<section bind:this={editor} tabindex="-1" class="panel stack scroll-mt-60 lg:scroll-mt-32 outline-none">
				{#if active === 'details'}
					<h2 class="subheading">Course details</h2>
					{#if live}
						<p class="muted">Members see the current course until you publish changes. Its ID and assignments stay the same.</p>
					{/if}
					<label class="field">Course title<input required maxlength="140" bind:value={title}/></label>
					<label class="field">Description<textarea rows="3" maxlength="1200" bind:value={summary} placeholder="What will members learn?"></textarea></label>
					<h2 class="subheading border-t pt-4">Certification</h2>
					<div class="flex flex-wrap items-center gap-4">
						<label class="field">Valid for (days)<input type="number" required min="0" max="3650" bind:value={days}/></label>
						<p class="muted">Use 0 for no expiry. After expiry members must retrain.</p>
					</div>
					<label class="field"><input type="checkbox" bind:checked={practical}/> Require instructor approval</label>
					<div class="row border-t pt-4">
						<p class="muted">Drafts save automatically after you stop typing.</p>
						{#if modules.length}
							<button class="secondary" onclick={() => select(modules[0])}>Edit first module →</button>
						{:else}<button class="secondary" onclick={addModule}>+ Add module</button>{/if}
					</div>
					{#if live}
						<div class="flex flex-wrap gap-3 border-t pt-4">
							{#if hasEdits}
								<button form="course-save" class="caution" name="operation" value="discard" disabled={saving}
									data-confirm="Discard all unpublished changes and return to the live course?">Discard changes</button>
							{:else}
								<button form="course-save" class="secondary" name="operation" value="archive" disabled={saving || dirty}
									data-confirm="Archive this course for all members? Existing certificates are preserved.">Archive course</button>
							{/if}
						</div>
					{/if}
				{:else if active === 'review'}
					<h2 class="subheading">Review course</h2>
					<p class="muted">{modules.length} {modules.length === 1 ? 'module' : 'modules'} · {total} {total === 1 ? 'lesson' : 'lessons'} · {questions} {questions === 1 ? 'question' : 'questions'}</p>
					{#if issues.length}
						<p class="font-semibold">Before publishing, resolve {issues.length} {issues.length === 1 ? 'item' : 'items'}.</p>
						{#each issues as issue}
							<button class="row text-left border-t pt-3 hover:underline" onclick={() => select(issue.target)}>
								<span><span class="eyebrow block">{issue.where}</span>{issue.message}</span><span aria-hidden="true">→</span>
							</button>
						{/each}
					{:else}
						<p class="notice">All required fields are complete.</p>
					{/if}
					<p class="muted">{data.actor.admin ? 'Check the preview and verify all resources before publishing.' : 'An administrator can review and publish your saved draft.'}</p>
				{:else if active === 'quiz'}
					<QuizEditor {upload} bind:quiz={outline.quiz} bind:feedback={outline.feedback} bind:passing {modules} {questions} {moveQuestion}/>
				{:else if current && active === current.quiz}
					{#key current.quiz}
						<div class="row">
							<p class="eyebrow break-words">Module {moduleIndex+1} · {current.title || 'Untitled module'}</p>
							<button class="caution" onclick={() => removeQuiz(current)}>Remove quiz</button>
						</div>
						<label class="field">Quiz title
							<input maxlength="140" bind:value={current.quiz.title} placeholder="Module {moduleIndex+1} quiz"/>
						</label>
						<QuizEditor {upload} bind:quiz={current.quiz.questions} bind:feedback={current.quiz.feedback} bind:passing={current.quiz.passing}
							{modules} {moduleIndex} {questions} {moveQuestion}/>
					{/key}
				{:else if current && active === current}
					<div class="row">
						<h2 class="subheading">Module {moduleIndex+1}</h2>
						<ItemActions bind:items={outline.modules} index={moduleIndex} kind="module" {select} prepareCopy={prepareModuleCopy}
							canCopy={modules.length < limits.modules && total + current.lessons.length <= limits.lessons &&
								questions + (current.quiz?.questions.length || 0) <= limits.questions}/>
					</div>
					<label class="field">Module title<input maxlength="140" bind:value={current.title} placeholder="Name this group of lessons"/></label>
					{#each current.lessons as l,j (l)}
						<button class="row text-left border-t pt-4 hover:underline" onclick={() => select(l)}>
							<span class="min-w-0 break-words">{moduleIndex+1}.{j+1} · {l.title || 'Untitled lesson'}</span>
							<span class="text-sm font-semibold">Edit lesson →</span>
						</button>
					{/each}
					<div><button class="secondary" disabled={total >= limits.lessons} onclick={() => addLesson(current)}>+ Add lesson</button></div>
					<div class="row border-t pt-4">
						<div class="min-w-0 break-words">
							<h3 class="font-semibold">{current.quiz?.title || 'Module quiz'}</h3>
							<p class="muted">{current.quiz ? (current.quiz.passing ? current.quiz.passing+'% to pass' : 'Answer all questions') : 'Optional check after the last lesson in this module.'}</p>
						</div>
						<button class="secondary" disabled={!current.quiz && questions >= limits.questions} onclick={() => openQuiz(current)}>
							{current.quiz ? 'Edit quiz →' : '+ Add module quiz'}
						</button>
					</div>
				{:else if current && lessonIndex >= 0}
					{@const lesson = current.lessons[lessonIndex]}
					<div class="row">
						<h2 class="subheading">Lesson {moduleIndex+1}.{lessonIndex+1}</h2>
						<ItemActions bind:items={current.lessons} index={lessonIndex} kind="lesson" {select} fallback={current} canCopy={total < limits.lessons}/>
					</div>
					<div class="grid sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)] gap-3">
						<label class="field">Lesson title<input maxlength="140" bind:value={lesson.title} placeholder="Name this lesson"/></label>
						<label class="field">Module<select value={moduleIndex} onchange={e => transfer(Number(e.currentTarget.value))}>
							{#each modules as m,i}<option value={i}>{i+1} · {m.title || 'Untitled module'}</option>{/each}
						</select></label>
					</div>
					{#key lesson}
						<LessonEditor bind:blocks={lesson.blocks} {upload}/>
					{/key}
				{/if}
			</section>
		</div>
	{/if}
</div>

<style>
	@media (max-width: 480px) {
		.controls button { @apply text-xs px-2; }
	}
	.entry { @apply flex w-full gap-2 text-left text-sm font-semibold rounded-md px-2 py-2 hover:bg-gray-100 disabled:opacity-50; overflow-wrap: anywhere; }
	.entry.selected { @apply bg-gray-100 text-gray-950; box-shadow: inset 3px 0 var(--primary-color); }
</style>
