<script>
	import LessonContent from './LessonContent.svelte';
	let { outline, title, summary, practical, days, passing } = $props();
	let answers = $state([]);
	let reveal = $state(false);
	const quiz = $derived(outline.quiz);
	const ready = $derived(quiz.every((q, i) => q.correct !== null && answers[i] != null));
	const score = $derived(Math.floor(100 * quiz.filter((q, i) => answers[i] === q.correct).length / quiz.length));
</script>

<div class="stack max-w-3xl mx-auto [overflow-wrap:anywhere]">
	<section class="panel stack">
		<h2 class="text-2xl font-bold">{title}</h2>
		{#if summary}<p class="text-gray-600">{summary}</p>{/if}
		<p class="muted">{practical ? 'Instructor approval' : 'Online completion'} · {days ? days+' days' : 'No expiry'}{quiz.length ? ' · '+passing+'% to pass' : ''}</p>
	</section>
	{#each outline.modules as m,i}
		{#each m.lessons as lesson}
			<section class="panel stack">
				<p class="eyebrow">Module {i+1} · {m.title}</p>
				<LessonContent {lesson}/>
			</section>
		{/each}
	{/each}
	{#if quiz.length}
		<section class="panel stack">
			<h2 class="subheading">Final quiz</h2>
			<p class="muted">Try the quiz without recording an attempt. Pass mark · {passing}%</p>
			{#each quiz as q,i}
				<fieldset class="space-y-2 min-w-0">
					<legend class="font-semibold mb-2">{i+1}. {q.prompt}</legend>
					{#each q.choices as choice,j}
						<label class="flex items-start gap-3 border rounded-lg p-3 cursor-pointer hover:bg-gray-50">
							<input type="radio" name="preview-{i}" class="mt-1" value={j} bind:group={answers[i]}/>
							<span>{choice}{reveal && q.correct === j ? ' ✓ Correct' : ''}</span>
						</label>
					{/each}
				</fieldset>
			{/each}
			<div class="row">
				<button type="button" class="secondary" onclick={() => reveal = !reveal}>{reveal ? 'Hide answers' : 'Show answers'}</button>
				{#if reveal && ready}<strong role="status">{score}% · {score >= passing ? 'Passed' : 'Try again'}</strong>{/if}
			</div>
		</section>
	{/if}
</div>
