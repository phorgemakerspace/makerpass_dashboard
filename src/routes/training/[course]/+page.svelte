<script>
	import CourseBuilder from '$lib/components/CourseBuilder.svelte';
	export let data;
	export let form;
</script>

{#key data.course.course + data.course.revision}
	<CourseBuilder {data} {form}/>
{/key}
