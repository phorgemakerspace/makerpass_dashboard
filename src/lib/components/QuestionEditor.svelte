<script>
	import LessonEditor from './LessonEditor.svelte';
	import { untrack } from 'svelte';
	import { questionTypes, changeType, fieldContent } from '../quiz.js';
	import { removeAnswer } from '../course-content.js';
	let { question = $bindable(), number, group, upload } = $props();
	const type = $derived(question.type ?? 'single');

	// A choice keeps its own editor history when the preceding choice is removed.
	let keys = $state(untrack(() => question.choices?.map(() => ({}))));
	function addChoice() {
		keys.push({});
		question.choices.push('');
	}
	function deleteChoice(index) {
		keys.splice(index,1);
		removeAnswer(question,index);
	}

	function chooseType(event) {
		const input = event.currentTarget;
		const next = input.value;
		const keepsChoices = question.choices && (next === 'single' || next === 'multiple');
		const hasAnswers = type === 'short' ? question.correct.some(s => s.trim()) :
			type === 'numeric' ? question.correct != null :
			type === 'boolean' ? question.correct != null : question.choices.some(c => fieldContent(c).filled);
		if (!keepsChoices && hasAnswers && !confirm('Keep the question text and replace the answers with the new format?')) {
			input.value = type;
			return;
		}
		question = changeType(question, next);
	}

	function toggleCorrect(index, checked) {
		question.correct = checked ? [...question.correct, index].sort((a,b) => a-b) :
			question.correct.filter(i => i !== index);
	}
</script>

<label class="field sm:max-w-xs">Question type
	<select value={type} onchange={chooseType}>
		{#each Object.entries(questionTypes) as [key, label]}<option value={key}>{label}</option>{/each}
	</select>
</label>
<LessonEditor {upload} label="Question text" placeholder="Write your question…" limit={1000} bind:value={question.prompt}/>

{#if type === 'short'}
	<div class="space-y-2">
		<p class="field">Accepted answers</p>
		<p class="muted">Any one of these answers earns credit. Extra spaces are ignored.</p>
		{#each question.correct as answer, j}
			<div class="flex gap-3 items-center">
				<input class="input" aria-label="Accepted answer {j+1}" maxlength="500" bind:value={question.correct[j]} placeholder={j ? 'Alternative answer' : 'Expected answer'}/>
				{#if question.correct.length > 1}
					<button type="button" class="text-sm text-red-800" aria-label="Remove accepted answer {j+1}" onclick={() => question.correct.splice(j,1)}>Remove</button>
				{/if}
			</div>
		{/each}
		<div class="row pt-1">
			{#if question.correct.length < 10}
				<button type="button" class="textlink" onclick={() => question.correct.push('')}>+ Add alternative</button>
			{/if}
			<label class="flex items-center gap-2 text-sm"><input type="checkbox" bind:checked={question.caseSensitive}/> Match capitalization</label>
		</div>
	</div>
{:else if type === 'numeric'}
	<div class="grid sm:grid-cols-2 gap-3">
		<label class="field">Correct number
			<input type="number" step="any" value={question.correct} oninput={e => question.correct = e.currentTarget.value === '' ? null : e.currentTarget.valueAsNumber}/>
		</label>
		<label class="field">Tolerance (±)
			<input type="number" min="0" step="any" value={question.tolerance} oninput={e => question.tolerance = e.currentTarget.value === '' ? null : e.currentTarget.valueAsNumber}/>
		</label>
	</div>
	<p class="muted">Specify units in the question. Use zero tolerance for an exact match.</p>
{:else if type === 'boolean'}
	<div class="space-y-2">
		<p class="field">Correct answer</p>
		<div class="flex gap-3">
			{#each question.choices as choice, j}
				<label class="flex items-center gap-2 border rounded-lg py-2 px-4 cursor-pointer has-[:checked]:bg-gray-50">
					<input type="radio" name={group} checked={question.correct === j} onchange={() => question.correct = j}/>{choice}
				</label>
			{/each}
		</div>
	</div>
{:else}
	<p class="muted">{type === 'multiple' ? 'Check every correct answer. Learners must select exactly this set to earn credit.' : 'Select the correct answer.'}</p>
	{#each question.choices as choice, j (keys[j])}
		<div class="flex items-start gap-3">
			<div class="pt-1">
				{#if type === 'multiple'}
					<input type="checkbox" aria-label="Correct answer {j+1} for question {number}"
						checked={question.correct.includes(j)} onchange={e => toggleCorrect(j,e.currentTarget.checked)}/>
				{:else}
					<input type="radio" aria-label="Correct answer {j+1} for question {number}" name={group}
						checked={question.correct === j} onchange={() => question.correct = j}/>
				{/if}
			</div>
			<div class="min-w-0 flex-1">
				<LessonEditor {upload} label={'Answer '+(j+1)} placeholder="Write an answer or add an image…" limit={500}
					bind:value={question.choices[j]}>
					{#snippet actions()}
						{#if question.choices.length > 2}
							<button type="button" class="text-sm text-red-800" aria-label="Remove answer {j+1} for question {number}" onclick={() => deleteChoice(j)}>Remove</button>
						{/if}
					{/snippet}
				</LessonEditor>
			</div>
		</div>
	{/each}
	{#if question.choices.length < 6}<button type="button" class="textlink" onclick={addChoice}>+ Add answer</button>{/if}
{/if}
<LessonEditor {upload} label="Explanation (optional)" placeholder="Explain the reasoning or point to the lesson to review…"
	limit={3000} bind:value={question.explanation}/>
