<script>
	import { tick } from 'svelte';
	import { limits, removeAnswer } from '../course-content.js';
	import ItemActions from './ItemActions.svelte';

	let { quiz = $bindable(), passing = $bindable() } = $props();
	let questions;
	// Reordering must not briefly put two selected radios in the same group.
	const groups = new WeakMap();
	let nextGroup = 0;
	function groupFor(question) {
		if (!groups.has(question)) groups.set(question, 'correct-' + nextGroup++);
		return groups.get(question);
	}

	async function add() {
		quiz.push({ prompt: '', choices: ['', ''], correct: null });
		await tick();
		questions.lastElementChild.querySelector('textarea').focus();
	}
</script>

<div class="row">
	<div>
		<h2 class="subheading">Final quiz</h2>
		<p class="muted">Optional · Members can retry until they pass.</p>
	</div>
	<label class="field">Quiz pass mark (%)
		<input type="number" required min="1" max="100" bind:value={passing}/>
	</label>
</div>
<div class="stack" bind:this={questions}>
	{#each quiz as q, i (q)}
		<fieldset class="border rounded-xl p-4 space-y-4 min-w-0">
			<div class="row">
				<strong>Question {i+1}</strong>
				<ItemActions bind:items={quiz} index={i} kind="question" canCopy={quiz.length < limits.questions}/>
			</div>
			<label class="field">Question text<textarea rows="2" maxlength="1000" bind:value={q.prompt}></textarea></label>
			<p class="muted">Select the correct answer.</p>
			{#each q.choices as choice, j}
				<div class="flex items-center gap-3">
					<input type="radio" aria-label="Correct answer {j+1} for question {i+1}" name={groupFor(q)}
						checked={q.correct === j} onchange={() => q.correct = j}/>
					<input class="input !mt-0" aria-label="Answer {j+1}" maxlength="500" bind:value={q.choices[j]} placeholder="Answer {j+1}"/>
					{#if q.choices.length > 2}
						<button type="button" class="text-sm text-red-800" aria-label="Remove answer {j+1}" onclick={() => removeAnswer(q,j)}>Remove</button>
					{/if}
				</div>
			{/each}
			{#if q.choices.length < 6}<button type="button" class="textlink" onclick={() => q.choices.push('')}>+ Add answer</button>{/if}
		</fieldset>
	{/each}
</div>
<div><button type="button" class="secondary" onclick={add} disabled={quiz.length >= limits.questions}>+ Add question</button></div>
