<script>
	import { answerIssues, choiceLabel, gradeQuiz, questionTypes, quizFeedback } from '../quiz.js';
	import QuizContent from './QuizContent.svelte';
	import QuizFeedback from './QuizFeedback.svelte';
	let { quiz, passing, preview, answers = $bindable(), progress, feedback } = $props();
	let reveal = $state(false);
	const result = $derived(preview && reveal && quiz.every(q => !answerIssues(q).length) ? gradeQuiz(quiz,answers) : null);

	function record(i, values) {
		answers = { ...answers, [i]: values };
	}

	function toggle(i, value, checked) {
		const selected = answers?.[i] ?? [];
		record(i, checked ? [...selected, value] : selected.filter(v => v !== value));
	}
</script>

<p class="muted">
	{preview ? 'Try the quiz without recording an attempt.' : 'Answer every question.'}
	{passing === 0 ? 'Any score counts.' : 'Pass mark · '+passing+'%'}{progress?.attempts ? ' · Last score '+progress.score+'%' : ''}
</p>
{#each quiz as q,i}
	{@const selected = answers?.[i] ?? []}
	{@const multiple = q.type === 'multiple'}
	<fieldset class="min-w-0 space-y-2 mt-3" aria-describedby="prompt-{i}">
		<legend class="w-full border-t pt-4 text-xs font-medium text-gray-500">
			Question {i+1} · {questionTypes[q.type ?? 'single']}
		</legend>
		<div id="prompt-{i}" class="font-semibold pb-1"><QuizContent value={q.prompt}/></div>
		{#if q.type === 'short' || q.type === 'numeric'}
			<label class="field">
				{#if q.type === 'numeric'}
					Enter a number
					<input type="number" step="any" name="answer-{i}" required={!preview}
						value={selected[0] ?? ''} oninput={e => record(i,[e.currentTarget.value])}/>
				{:else}
					{q.caseSensitive ? 'Your answer (case sensitive)' : 'Your answer'}
					<input type="text" maxlength="500" name="answer-{i}" required={!preview} pattern=".*\S.*"
						value={selected[0] ?? ''} oninput={e => record(i,[e.currentTarget.value])}/>
				{/if}
			</label>
			{#if preview && reveal}
				<p class="notice">
					{#if q.type === 'short'}Accepted answers · {q.correct.join(' / ')}
					{:else}Correct number · {q.correct ?? 'Missing'}{q.tolerance ? ' ± '+q.tolerance : ''}{/if}
				</p>
			{/if}
		{:else}
			<div class={q.type === 'boolean' ? 'grid grid-cols-2 gap-2' : 'space-y-2'}>
				{#each q.choices as choice,j}
					{@const correct = preview && reveal && (multiple ? q.correct.includes(j) : q.correct === j)}
					{@const id = 'choice-'+i+'-'+j}
					<div class="relative flex items-start gap-3 border rounded-lg p-3 hover:bg-gray-50 has-[:checked]:bg-gray-50 has-[:checked]:border-gray-500">
						<label for={id} class="absolute inset-0 cursor-pointer"><span class="sr-only">{choiceLabel(choice) || 'Answer '+(j+1)}</span></label>
						{#if multiple}
							<input type="checkbox" {id} name="answer-{i}" class="relative mt-1 cursor-pointer" value={j}
								required={!preview && !j && !selected.length} checked={selected.includes(String(j))}
								onchange={e => toggle(i,String(j),e.currentTarget.checked)}/>
						{:else}
							<input type="radio" {id} name="answer-{i}" class="relative mt-1 cursor-pointer" value={j} required={!preview}
								checked={selected[0] === String(j)} onchange={() => record(i,[String(j)])}/>
						{/if}
						<div class="choice-body flex-1 min-w-0">
							<QuizContent value={choice}/>
							{#if correct}<span class="block text-sm text-emerald-800 font-semibold">✓ Correct</span>{/if}
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</fieldset>
{/each}
{#if preview}
	<div class="row">
		<button type="button" class="secondary" onclick={() => reveal = !reveal}>{reveal ? 'Hide answers' : 'Show answers'}</button>
		{#if reveal}
			{#if result?.score != null}
				<strong role="status">{result.score}% · {passing === 0 ? 'Completed' : result.score >= passing ? 'Passed' : 'Try again'}</strong>
			{:else}
				<span class="muted" role="status">{result ? 'Answer all questions to see your score.' : 'Finish the answer key to preview scoring.'}</span>
			{/if}
		{/if}
	</div>
	{#if result?.score != null}
		{@const rows = quizFeedback(quiz,answers,feedback)}
		<h3 class="font-semibold">Learner feedback</h3>
		{#if rows}<QuizFeedback {rows}/>{:else}<p class="muted">Learners will see their score only.</p>{/if}
	{/if}
{/if}

<style>
	/* The associated label covers the card. Keep embedded controls independent. */
	.choice-body { pointer-events:none; }
	.choice-body :global(:is(a,video,iframe)) { pointer-events:auto; position:relative; }
</style>
