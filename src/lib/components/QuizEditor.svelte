<script>
	import { tick } from 'svelte';
	import { limits } from '../course-content.js';
	import { feedbackOptions, newQuestion } from '../quiz.js';
	import QuestionEditor from './QuestionEditor.svelte';
	import ItemActions from './ItemActions.svelte';

	let { quiz = $bindable(), passing = $bindable(), feedback = $bindable(), modules, moduleIndex = -1, questions, moveQuestion, upload } = $props();
	let list;
	// Reordering must not briefly put two selected radios in the same group.
	const groups = new WeakMap();
	let nextGroup = 0;
	function groupFor(question) {
		if (!groups.has(question)) groups.set(question, 'correct-' + nextGroup++);
		return groups.get(question);
	}

	async function add() {
		quiz.push(newQuestion());
		await tick();
		list.lastElementChild.querySelector('[role="textbox"]').focus();
	}
</script>

<div class="row">
	<div>
		<h2 class="subheading">{moduleIndex < 0 ? 'Final quiz' : 'Module quiz'}</h2>
		<p class="muted">{moduleIndex < 0 ? 'Leave empty to omit the final quiz.' : 'Appears after the last lesson in this module.'}</p>
	</div>
	<span class="muted">{questions} / {limits.questions} questions across all quizzes</span>
</div>
<div class="flex gap-4 flex-wrap items-end">
	{#if moduleIndex >= 0}
		<label class="field">To continue, learners must
			<select value={passing === 0 ? 'submit' : 'pass'} onchange={e => passing = e.currentTarget.value === 'submit' ? 0 : 80}>
				<option value="pass">Reach the pass mark</option>
				<option value="submit">Answer all questions</option>
			</select>
		</label>
	{/if}
	{#if moduleIndex < 0 || passing !== 0}
		<label class="field">Quiz pass mark (%)
			<input type="number" required min="1" max="100" value={passing}
				oninput={e => passing = e.currentTarget.valueAsNumber || undefined}/>
		</label>
	{/if}
</div>
<p class="muted">{passing === 0 ? 'Any score counts. The result is recorded after one submission.' : 'Learners can retry until they pass.'}</p>
<fieldset class="rounded-xl bg-gray-50 px-4 pb-4 space-y-2">
	<legend class="font-semibold text-sm pt-3">After each submission</legend>
	{#each Object.entries(feedbackOptions) as [key, label]}
		<label class="flex gap-2 items-start text-sm">
			<input class="mt-0.5" type="checkbox" checked={!!feedback?.[key]}
				onchange={e => feedback = { ...feedback, [key]: e.currentTarget.checked }}/>{label}
		</label>
	{/each}
	<p class="muted">These settings also apply before a retry. Leave all unchecked to show only the score.</p>
</fieldset>
<div class="stack" bind:this={list}>
	{#each quiz as q, i (q)}
		<fieldset class="border rounded-xl p-4 space-y-4 min-w-0">
			<div class="row">
				<strong>Question {i+1}</strong>
				<ItemActions bind:items={quiz} index={i} kind="question" canCopy={questions < limits.questions}/>
			</div>
			<QuestionEditor {upload} bind:question={quiz[i]} number={i+1} group={groupFor(q)}/>
			{#if modules.length}
				<label class="field">Move question {i+1} to
					<select onchange={e => moveQuestion(i, Number(e.currentTarget.value))}>
						<option value="" disabled selected>Choose a quiz…</option>
						{#each modules as m, j}
							{#if j !== moduleIndex}<option value={j}>Module {j+1} · {m.title || 'Untitled module'}{m.quiz ? '' : ' (new quiz)'}</option>{/if}
						{/each}
						{#if moduleIndex >= 0}<option value="-1">Final quiz</option>{/if}
					</select>
				</label>
			{/if}
		</fieldset>
	{/each}
</div>
<div><button type="button" class="secondary" onclick={add} disabled={questions >= limits.questions}>+ Add question</button></div>
