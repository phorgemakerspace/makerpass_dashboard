<script>
	export let lesson;
</script>

<div class="stack">
	<h3 class="text-xl font-bold break-words">{lesson.title}</h3>
	{#if lesson.body}<p class="whitespace-pre-wrap break-words leading-7">{lesson.body}</p>{/if}
	{#if /^https:\/\//i.test(lesson.url)}
		{#if lesson.media === 'image'}
			<img class="max-h-96 self-start object-contain rounded-lg" src={lesson.url} alt={lesson.title} referrerpolicy="no-referrer"/>
		{:else if lesson.media === 'video' && /\.(webm|mp4|mov)(\?|$)/i.test(lesson.url)}
			<!-- svelte-ignore a11y_media_has_caption (authors supply captioned media and lesson text) -->
			<video class="w-full rounded-lg max-h-96" src={lesson.url} controls preload="metadata"></video>
		{/if}
		<a class="textlink" href={lesson.url} target="_blank" rel="noreferrer">Open {lesson.media === 'link' ? 'resource' : lesson.media} ↗</a>
	{/if}
</div>
