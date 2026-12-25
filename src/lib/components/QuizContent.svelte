<script>
	import LessonContent from './LessonContent.svelte';
	let { value } = $props();
</script>

<div class="quiz-content min-w-0">
	{#each Array.isArray(value) ? value : [value] as part}
		{#if part?.type === 'page'}
			<LessonContent page={part}/>
		{:else}
			<div class="whitespace-pre-wrap">{part}</div>
		{/if}
	{/each}
</div>

<style>
	.quiz-content { overflow-wrap:anywhere; }
	.quiz-content > :global(* + *) { @apply border-t mt-2 pt-2; }
	/* The editor leaves a typing position below media. */
	.quiz-content :global(.lesson-page > .page-media + p:last-child:empty) { display:none; }
</style>
