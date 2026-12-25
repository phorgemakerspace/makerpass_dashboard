<script>
	import CoursePlayer from '$lib/components/CoursePlayer.svelte';
	let { data, form } = $props();
</script>

<svelte:head><title>{data.course.title} | Learning</title></svelte:head>
<div class="workspace">
	<div class="row print:hidden">
		<a class="textlink" href="/learning">← My learning</a>
		{#if data.machine}<a class="secondary" href="/job/{data.machine}" data-sveltekit-reload>Return to job log</a>{/if}
	</div>
	<h1 class="heading print:hidden">{data.course.title}</h1>
	{#key data.course.course}
		<CoursePlayer {...data} {form}/>
	{/key}
</div>
