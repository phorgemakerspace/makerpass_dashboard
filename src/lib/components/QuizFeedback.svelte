<script>
	import QuizContent from './QuizContent.svelte';
	let { rows } = $props();
</script>

{#each rows as row}
	<section class="border-t pt-4 space-y-3 text-sm min-w-0">
		<div class="flex gap-3 items-center">
			<h3 class="font-semibold">Question {row.number}</h3>
			{#if row.right != null}
				<span class="tag {row.right ? 'good' : 'bg-red-50 text-red-800'}">{row.right ? '✓ Correct' : 'Incorrect'}</span>
			{/if}
		</div>
		<div class="font-semibold text-base"><QuizContent value={row.prompt}/></div>
		{#if row.response}
			<div><strong>Your answer</strong><QuizContent value={row.response}/></div>
		{/if}
		{#if row.solution}
			<div class="text-emerald-900"><strong>Correct answer</strong><QuizContent value={row.solution}/></div>
		{/if}
		{#if row.explanation}
			<div class="leading-6 bg-gray-50 rounded-lg p-3">
				<strong>Explanation</strong>
				<QuizContent value={row.explanation}/>
			</div>
		{/if}
	</section>
{/each}
