<script>
	import { enhance } from '$app/forms';
	import LessonContent from '$lib/components/LessonContent.svelte';
	export let data;
	export let form;
	$: course = data.course;
	$: lessons = course.content.modules.flatMap((m,i) => m.lessons.map(l => ({...l, module:m.title, number:i+1})));
	$: quiz = course.content.quiz;
	$: p = data.progress;
	$: cert = data.certificate;
	$: valid = cert?.validity === 'Valid';
	$: started = p && p.state !== 'certified';
	$: done = p?.done || 0;
	$: current = lessons[done];
	let busy = false;
	function submit() {
		busy = true;
		return async ({update}) => {
			await update();
			busy = false;
		};
	}
</script>
<svelte:head><title>{course.title} | Learning</title></svelte:head>
<div class="workspace max-w-5xl">
	<div class="row print:hidden">
		<a class="textlink" href="/learning">← My learning</a>
		{#if data.machine}<a class="secondary" href="/job/{data.machine}" data-sveltekit-reload>Return to job log</a>{/if}
	</div>
	<div class="print:hidden">
		<h1 class="heading">{course.title}</h1>
		<p class="mt-2 text-gray-600 break-words">{course.summary}</p>
	</div>
	{#if form?.error}<p role="alert" class="problem">{form.error}</p>{/if}
	{#if form?.retry}<p role="alert" class="problem">{form.retry}</p>{/if}
	{#if form?.message}<p role="status" class="notice print:hidden">{form.message}</p>{/if}
	<div class="grid lg:grid-cols-[minmax(0,1fr)_18rem] gap-5 items-start print:block">
		<div class="stack">
			{#if valid}
				<section class="panel stack text-center border-t-4" style="border-top-color:var(--primary-color)">
					<p class="eyebrow mt-3">Certificate of completion</p>
					<strong class="text-3xl break-words">{data.name}</strong>
					<h2 class="text-xl font-semibold break-words">{cert.title}</h2>
					<p class="muted">{cert.issuer || 'Imported course completion'}{p?.score != null ? ' · Quiz '+p.score+'%' : ''}</p>
					{#if p?.feedback}<p class="muted break-words">{p.feedback}</p>{/if}
					<div class="border-y py-4 text-sm">
						<p>Issued {cert.completed_at} UTC</p>
						<p>{cert.expires_at ? 'Expires '+cert.expires_at+' UTC' : 'No expiry'}</p>
					</div>
					<p class="text-xs font-mono break-all text-gray-500">{cert.certificate}</p>
					{#if data.onboarding}<a href="/account" class="action print:hidden">Continue onboarding</a>{/if}
					<button class="secondary self-center print:hidden" on:click={() => window.print()}>Print certificate</button>
				</section>
			{:else}
				<form method="POST" use:enhance={submit} class="panel stack">
					<input type="hidden" name="revision" value={p?.revision || 0}/>
					{#if !started}
						<h2 class="subheading">{cert ? 'Retraining required' : 'Before you begin'}</h2>
						{#if cert}<p class="muted">Your previous certification is {cert.validity.toLowerCase()}.</p>{/if}
						<p>Complete {lessons.length} {lessons.length === 1 ? 'lesson' : 'lessons'} at your own pace. Your progress is saved after each lesson.</p>
						{#if quiz.length}<p>Pass the {quiz.length}-question quiz with a score of {course.passing}% or higher.</p>{/if}
						{#if course.practical}<p>An instructor must approve your practical demonstration before certification.</p>{/if}
						<button class="action" name="operation" value="start" disabled={busy}>{cert ? 'Start retraining' : 'Start course'}</button>
					{:else if p.state === 'pending' || p.state === 'returned'}
						<h2 class="subheading">{p.state === 'pending' ? 'Awaiting instructor approval' : 'More practice requested'}</h2>
						{#if p.score != null}<p>Quiz passed · {p.score}%</p>{/if}
						{#if p.feedback}<p class="muted break-words">Instructor feedback · {p.feedback}</p>{/if}
						{#if p.state === 'returned'}
							<button class="action" name="operation" value="resubmit" disabled={busy}>Request another review</button>
						{:else}
							<p class="muted">Arrange your practical demonstration with staff. Your certification will appear here after approval.</p>
							<button type="button" class="secondary" on:click={() => window.location.reload()}>Refresh status</button>
						{/if}
					{:else if current}
						<p class="eyebrow">Module {current.number} · {current.module}</p>
						<LessonContent lesson={current}/>
						<input type="hidden" name="index" value={done}/>
						<button class="action" name="operation" value="lesson" disabled={busy}>Complete lesson</button>
					{:else}
						<h2 class="subheading">Final quiz</h2>
						<p class="muted">Select one answer per question. Pass mark · {course.passing}%{p.attempts ? ' · Last score '+p.score+'%' : ''}</p>
						{#each quiz as q,i}
							<fieldset class="min-w-0 space-y-2">
								<legend class="font-semibold break-words mb-2">{i+1}. {q.prompt}</legend>
								{#each q.choices as choice,j}
									<label class="flex gap-3 items-start p-3 border rounded-lg cursor-pointer hover:bg-gray-50">
										<input type="radio" name="answer-{i}" value={j} required class="mt-1"/>
										<span class="min-w-0 break-words">{choice}</span>
									</label>
								{/each}
							</fieldset>
						{/each}
						<button class="action" name="operation" value="quiz" disabled={busy}>Submit quiz</button>
					{/if}
				</form>
			{/if}
			{#if done || valid}
				<section class="panel stack print:hidden">
					<h2 class="subheading">Review lessons</h2>
					{#each lessons.slice(0,valid ? lessons.length : done) as lesson}
						<details class="border-t pt-3"><summary class="break-words">{lesson.title}</summary>
							<div class="mt-4"><LessonContent {lesson}/></div>
						</details>
					{/each}
				</section>
			{/if}
		</div>
		<aside class="panel stack print:hidden">
			<div class="row"><h2 class="subheading">Course outline</h2><span class="tag">{valid ? 'Certified' : done+'/'+lessons.length}</span></div>
			<progress class="w-full h-2 accent-[var(--primary-color)]" aria-label="Lesson progress" max={lessons.length} value={valid ? lessons.length : done}></progress>
			{#each lessons as l,i}
				{#if i === 0 || lessons[i-1].number !== l.number}<p class="eyebrow break-words">{l.module}</p>{/if}
				<p class="text-sm break-words" class:font-semibold={i === done && started}>{i < done || valid ? '✓' : i+1+'.'} {l.title}</p>
			{/each}
			{#if quiz.length}<p class="muted">Final quiz · {course.passing}% to pass</p>{/if}
			{#if course.practical}<p class="muted">Practical demonstration</p>{/if}
			<p class="muted border-t pt-3">{course.valid_days ? 'Certificate valid for '+course.valid_days+' days' : 'No certificate expiry'}</p>
		</aside>
	</div>
</div>
