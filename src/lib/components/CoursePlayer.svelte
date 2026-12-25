<script>
	import { enhance } from '$app/forms';
	import { tick } from 'svelte';
	import { courseOutline } from '../course-outline.js';
	import CourseOutline from './CourseOutline.svelte';
	import CourseQuiz from './CourseQuiz.svelte';
	import QuizFeedback from './QuizFeedback.svelte';
	import LessonContent from './LessonContent.svelte';

	let { course, progress, certificate, name, onboarding, form, preview = false } = $props();
	const outline = $derived(courseOutline(course, progress, certificate, preview));
	const quiz = $derived(course.content.quiz);
	const moduleQuizzes = $derived(outline.groups.filter(g => g.quiz).map(g => g.quiz));
	let selection = $state(null);
	let dismissed = $state.raw();
	const review = $derived(form?.review !== dismissed ? form?.review : null);
	const selected = $derived(outline.steps[selection]);
	const active = $derived(selected && !selected.locked ? selected : outline.current);
	const previous = $derived(outline.steps[active.position-1]);
	const next = $derived(outline.steps[active.position+1]);
	const resume = $derived({
		lesson: 'Resume course', quiz: 'Resume quiz', review: 'Check review', certificate: 'View certificate'
	}[outline.current.kind]);
	let answers = $state({});
	let busy = $state(false);
	let content = $state();

	function navigate(step) {
		dismissed = form?.review;
		select(step);
	}

	async function select(step) {
		selection = step?.position ?? null;
		await tick();
		if (!content) return;
		content.focus({ preventScroll: true });
		if (content.getBoundingClientRect().top < 96)
			content.scrollIntoView({ block: 'start' });
	}

	function submit({ cancel }) {
		if (preview || busy) return cancel();
		busy = true;
		return async ({ update, result }) => {
			try {
				await update();
				if (result.type === 'success') answers = {};
				await select(null);
			} finally {
				busy = false;
			}
		};
	}
</script>

<div class="grid lg:grid-cols-[19rem_minmax(0,1fr)] gap-5 lg:gap-7 items-start print:block [overflow-wrap:anywhere]">
	<CourseOutline {outline} active={outline.steps[review?.position] ?? active} select={navigate} {preview} {busy}/>
	<section bind:this={content} tabindex="-1" aria-label={review?.title ?? active.title}
		class="stack focus:outline-none scroll-mt-24 lg:scroll-mt-5">
		{#if form?.error}<p role="alert" class="problem">{form.error}</p>{/if}
		{#if !review && active === outline.current}
			{#if form?.retry}<p role="alert" class="problem">{form.retry}</p>{/if}
			{#if form?.moduleQuiz}<p role="status" class="notice print:hidden">{form.moduleQuiz}</p>{/if}
			{#if form?.message}<p role="status" class="sr-only print:hidden">{form.message}</p>{/if}
		{/if}
		{#if review}
			<div class="panel stack">
				<h2 class="text-2xl font-bold">{review.title}</h2>
				<p class={review.complete ? 'notice' : 'problem'} role="status">{review.score}% · {review.complete ? 'Quiz complete' : 'Review your answers and try again.'}</p>
				<QuizFeedback rows={review.rows}/>
				<button type="button" class="action self-end" onclick={() => navigate(null)}>
					{!review.complete ? 'Try again' : outline.certified ? 'View certificate' : 'Continue'} →
				</button>
			</div>
		{:else if active.kind === 'certificate'}
			<div class="panel stack text-center border-t-4" style="border-top-color:var(--primary-color)">
				<h2 class="eyebrow mt-3">Certificate of completion</h2>
				<strong class="text-3xl">{name}</strong>
				<p class="text-xl font-semibold">{certificate.title}</p>
				<p class="muted">{certificate.issuer || 'Imported course completion'}{progress?.score != null ? ' · Final quiz '+progress.score+'%' : ''}</p>
				{#if progress?.feedback}<p class="muted">{progress.feedback}</p>{/if}
				<div class="border-y py-4 text-sm">
					<p>Issued {certificate.completed_at} UTC</p>
					<p>{certificate.expires_at ? 'Expires '+certificate.expires_at+' UTC' : 'No expiry'}</p>
				</div>
				<p class="text-xs font-mono break-all text-gray-500">{certificate.certificate}</p>
				{#if onboarding}<a href="/account" class="action print:hidden">Continue onboarding</a>{/if}
				<div class="flex flex-wrap justify-center gap-3 print:hidden">
					<button type="button" class="secondary" onclick={() => select(outline.steps[1])}>Review lessons</button>
					<button type="button" class="action" onclick={() => window.print()}>Print certificate</button>
				</div>
			</div>
		{:else}
			<form method="POST" {@attach enhance(submit)} class="panel stack sm:!p-8" aria-busy={busy}>
				<input type="hidden" name="revision" value={progress?.revision || 0}/>
				{#key active.position}
					{#if active.kind === 'lesson'}
						<div class="row">
							<p class="eyebrow">Module {active.module+1} · {active.moduleTitle}</p>
							<div class="flex items-center gap-3">
								<span class="tag normal-case" class:good={active.complete}>{active.complete ? '✓ Completed' : 'Lesson '+(active.index+1)+' of '+outline.total}</span>
								{#if active.complete && next !== outline.current}
									<button type="button" class="textlink" disabled={busy} onclick={() => select(outline.current)}>{resume}</button>
								{/if}
							</div>
						</div>
						<LessonContent lesson={active.lesson}/>
					{:else if active.kind === 'overview'}
						<h2 class="text-2xl font-bold tracking-tight">Course overview</h2>
						{#if course.summary}<p class="text-gray-700 leading-7 whitespace-pre-line">{course.summary}</p>{/if}
						{#if certificate && active === outline.current}
							<p class="problem">Retraining required. Your previous certification is {certificate.validity.toLowerCase()}.</p>
						{/if}
						<dl class="text-sm divide-y">
							<div class="row py-3"><dt>Course content</dt><dd>{outline.groups.length} {outline.groups.length === 1 ? 'module' : 'modules'} · {outline.total} {outline.total === 1 ? 'lesson' : 'lessons'}</dd></div>
							{#if moduleQuizzes.length}
								<div class="row py-3"><dt>Module quizzes</dt><dd>{moduleQuizzes.length} · {moduleQuizzes.reduce((sum,q) => sum + q.questions.length,0)} total questions</dd></div>
							{/if}
							{#if quiz.length}
								<div class="row py-3"><dt>Final quiz</dt><dd>{quiz.length} {quiz.length === 1 ? 'question' : 'questions'} · {course.passing}% to pass</dd></div>
							{/if}
							<div class="row py-3"><dt>Completion</dt><dd>{course.practical ? 'Practical demonstration with an instructor' : 'Online'}</dd></div>
							<div class="row py-3"><dt>Certificate</dt><dd>{course.valid_days ? 'Valid for '+course.valid_days+' days' : 'No expiry'}</dd></div>
						</dl>
						{#if preview}
							<p class="muted">All lessons are open in preview. Progress won’t be recorded.</p>
						{:else if !outline.certified}
							<p class="muted">Complete each step in order. Your progress is saved after each lesson and quiz.</p>
						{/if}
					{:else if active.kind === 'quiz'}
						{#if active.quizId}
							<p class="eyebrow">Module {active.module+1} · {active.moduleTitle}</p>
							<input type="hidden" name="quizId" value={active.quizId}/>
						{/if}
						<h2 class="text-2xl font-bold tracking-tight">{active.title}</h2>
						{#if active.complete}
							{#if active.result?.score != null}
								<p>Recorded score · {active.result.score}% · {active.result.attempts} {active.result.attempts === 1 ? 'attempt' : 'attempts'}</p>
							{:else}<p>No further attempt is required.</p>{/if}
						{:else if active.questions.length}
							<CourseQuiz quiz={active.questions} passing={active.passing} feedback={active.feedback} progress={active.result} {preview} bind:answers={answers[active.quizId ?? 'final']}/>
						{:else}
							<p class="muted">No questions yet.</p>
						{/if}
					{:else if active.kind === 'review'}
						<h2 class="text-2xl font-bold tracking-tight">
							{active.complete ? 'Course certified' : progress.state === 'pending' ? 'Awaiting instructor approval' : 'More practice requested'}
						</h2>
						{#if progress?.score != null}<p>Final quiz passed · {progress.score}%</p>{/if}
						{#if progress?.feedback}<p class="notice">Instructor feedback · {progress.feedback}</p>{/if}
						{#if !active.complete && progress.state === 'pending'}
							<p class="muted">Arrange your practical demonstration with staff. Your certification will appear here after approval.</p>
						{/if}
					{/if}
				{/key}
				<div class="row border-t pt-5 mt-2 print:hidden">
					{#if previous}
						<button type="button" class="secondary" disabled={busy} onclick={() => select(previous)}>← {previous.kind === 'overview' ? 'Overview' : 'Previous'}</button>
					{/if}
					{#if !preview && active === outline.current}
						{#if active.kind === 'overview'}
							<button class="action ml-auto" name="operation" value="start" disabled={busy}>{certificate ? 'Start retraining' : 'Start course'} →</button>
						{:else if active.kind === 'lesson'}
							<input type="hidden" name="index" value={active.index}/>
							<button class="action" name="operation" value="lesson" disabled={busy}>Complete lesson →</button>
						{:else if active.kind === 'quiz'}
							<button class="action" name="operation" value="quiz" disabled={busy}>Submit quiz</button>
						{:else if progress.state === 'returned'}
							<button class="action" name="operation" value="resubmit" disabled={busy}>Request another review</button>
						{:else}
							<button type="button" class="secondary" onclick={() => window.location.reload()}>Refresh status</button>
						{/if}
					{:else if !preview && active.kind === 'overview'}
						<button type="button" class="action ml-auto" disabled={busy} onclick={() => select(outline.current)}>
							{resume} →
						</button>
					{:else if next && !next.locked}
						<button type="button" class="action ml-auto" disabled={busy} onclick={() => select(next)}>
							{next.kind === 'lesson' ? active.kind === 'overview' ? 'Preview lessons' : 'Next lesson' : next.title} →
						</button>
					{/if}
				</div>
			</form>
		{/if}
	</section>
</div>
