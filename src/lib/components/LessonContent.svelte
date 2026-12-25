<script>
	import { lessonBlocks, mediaSource, youtubeEmbed } from '../course-content.js';
	export let lesson;
</script>

<!-- Only the three inline styles from the editor are interpreted. All text is escaped. -->
{#snippet inline(text)}
	{#each text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g) as part, i}
		{#if i % 2 === 0}{part}{:else if part.startsWith('**')}<strong>{part.slice(2,-2)}</strong>{:else if part.startsWith('*')}<em>{part.slice(1,-1)}</em>{:else}<code class="bg-gray-100 text-gray-900 px-1 rounded">{part.slice(1,-1)}</code>{/if}
	{/each}
{/snippet}

<div class="stack [overflow-wrap:anywhere]">
	<h3 class="text-xl font-bold">{lesson.title}</h3>
	{#each lessonBlocks(lesson) as block}
		{#if block.type === 'heading'}
			<h4 class="text-lg font-semibold mt-2">{block.text}</h4>
		{:else if block.type === 'steps' || block.type === 'bullets'}
			<svelte:element this={block.type === 'steps' ? 'ol' : 'ul'}
				class="pl-6 space-y-2 leading-7 {block.type === 'steps' ? 'list-decimal' : 'list-disc'}">
				{#each block.text.split('\n').map(line => line.trim()).filter(Boolean) as line}
					<li>{@render inline(line)}</li>
				{/each}
			</svelte:element>
		{:else if block.type === 'warning' || block.type === 'note'}
			{@const warning = block.type === 'warning'}
			<div class="border-l-4 rounded-r-lg p-4 {warning ? 'bg-amber-50 border-amber-500 text-amber-950' : 'bg-sky-50 border-sky-500 text-sky-950'}">
				<strong>{warning ? 'Safety warning' : 'Note'}</strong>
				<p class="whitespace-pre-wrap leading-7 mt-1">{@render inline(block.text)}</p>
			</div>
		{:else if block.type === 'text'}
			<p class="whitespace-pre-wrap leading-7">{#if lesson.blocks}{@render inline(block.text)}{:else}{block.text}{/if}</p>
		{:else if mediaSource(block)}
			{@const src = mediaSource(block)}
			{@const player = block.type === 'video' && youtubeEmbed(src)}
			<figure class="space-y-2">
				{#if block.type === 'image'}
					<img class="max-h-96 object-contain rounded-lg" {src} alt={block.alt} referrerpolicy="no-referrer" loading="lazy"/>
				{:else if player}
					<iframe class="w-full aspect-video min-h-[200px] rounded-lg border-0" src={player}
						title={block.label || 'YouTube video · ' + lesson.title} loading="lazy"
						referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe>
				{:else if block.type === 'video' && (block.file || /\.(webm|mp4|mov)([?#]|$)/i.test(block.url))}
					<!-- svelte-ignore a11y_media_has_caption (authors supply captioned media and lesson text) -->
					<video class="w-full rounded-lg max-h-96" {src} controls preload="metadata"></video>
				{/if}
				<figcaption>
					<a class="textlink" href={src} target="_blank" rel="noreferrer">{block.label || block.filename || (player ? 'Watch on YouTube' : 'Open ' + (block.type === 'link' ? 'resource' : block.type))} ↗</a>
				</figcaption>
			</figure>
		{/if}
	{/each}
</div>
