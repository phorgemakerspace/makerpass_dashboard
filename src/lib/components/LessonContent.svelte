<script>
	import { lessonBlocks, mediaSource, validResource } from '../course-content.js';
	import { mediaLayout, mediaPlayer, pageDocument, tableLayout } from '../lesson-page.js';
	import './lesson-page.css';
	let { lesson, page } = $props();
	const elements = {
		paragraph:'p', heading:'h3', subheading:'h4', ordered_list:'ol', bullet_list:'ul', list_item:'li'
	};
	const marks = {bold:'strong', italic:'em', code:'code', strike:'s', underline:'u'};
</script>

{#snippet media(block)}
	{@const src = mediaSource(block)}
	{@const player = mediaPlayer(block)}
	{#if src}
		{@const layout = mediaLayout(block)}
		<figure class="page-media" data-align={layout.align} data-wrap={layout.wrap} data-sized={!!block.width} style:width={layout.width+'%'}>
			{#if block.type === 'image'}
				<img {src} alt={block.alt} referrerpolicy="no-referrer" loading="lazy"/>
			{:else if player?.type === 'iframe'}
				<iframe src={player.src} title={block.label || (lesson ? 'YouTube video · ' + lesson.title : 'Quiz video')} loading="lazy"
					referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe>
			{:else if player?.type === 'video'}
				<!-- svelte-ignore a11y_media_has_caption (authors supply captioned media and lesson text) -->
				<video {src} controls preload="metadata"></video>
			{/if}
			{#if lesson || block.type !== 'image' || block.label}
				<figcaption>
					<a href={src} target="_blank" rel="noreferrer">{block.label || block.filename || (player?.type === 'iframe' ? 'Watch on YouTube' : 'Open ' + (block.type === 'link' ? 'resource' : block.type))} ↗</a>
				</figcaption>
			{/if}
		</figure>
	{/if}
{/snippet}

{#snippet inline(node, i)}
	{@const mark = node.marks?.[i]}
	{#if !mark}{node.text}{:else if mark.type === 'link' && validResource(mark.attrs.href)}<a href={mark.attrs.href} target="_blank" rel="noreferrer">{@render inline(node,i+1)}</a>{:else if marks[mark.type]}<svelte:element this={marks[mark.type]}>{@render inline(node,i+1)}</svelte:element>{/if}
{/snippet}

{#snippet nodes(content)}
	{#each content ?? [] as node}
		{#if node.type === 'text'}{@render inline(node,0)}{:else if node.type === 'hard_break'}<br/>
		{:else if node.type === 'divider'}<hr/>
		{:else if node.type === 'media'}{@render media(node.attrs.resource)}
		{:else if node.type === 'note' || node.type === 'warning'}
			<aside data-kind={node.type}><strong>{node.type === 'note' ? 'Note' : 'Safety warning'}</strong><div>{@render nodes(node.content)}</div></aside>
		{:else if node.type === 'table'}
			{@const layout = tableLayout(node)}
			<div class="tableWrapper">
				<table style:min-width={layout.total+'px'} style:width={layout.fixed ? layout.total+'px' : '100%'}>
					<colgroup>{#each layout.widths as width}<col style:width={width ? width+'px' : undefined}/>{/each}</colgroup>
					<tbody>
						{#each node.content as row}
							<tr>
								{#each row.content ?? [] as cell}
									<svelte:element this={cell.type === 'table_header' ? 'th' : 'td'}
										colspan={cell.attrs.colspan} rowspan={cell.attrs.rowspan}>
										{@render nodes(cell.content)}
									</svelte:element>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else if elements[node.type]}
			<svelte:element this={elements[node.type]}>{@render nodes(node.content)}</svelte:element>
		{/if}
	{/each}
{/snippet}

<div class="lesson-page">
	{#if page}
		{@render nodes(page.doc.content)}
	{:else}
		<h2 class="text-2xl font-bold tracking-tight">{lesson.title || 'Untitled lesson'}</h2>
		{#each lessonBlocks(lesson) as block}
			{#if block.type === 'document'}
				<div class="clear-both border-t pt-3">
					<p class="eyebrow mb-1">Attachment</p>
					{@render media(block)}
				</div>
			{:else}
				{@render nodes(pageDocument([block], !lesson.blocks).content)}
			{/if}
		{/each}
	{/if}
</div>
