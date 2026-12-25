<script>
	import { tick } from 'svelte';
	import { blankBlock, limits, mediaTypes, textTypes, uploads, mediaSource, validResource, youtubeEmbed } from '../course-content.js';
	import ItemActions from './ItemActions.svelte';
	let { blocks = $bindable(), upload } = $props();
	let container;
	const types = { ...textTypes, ...mediaTypes };

	async function add(type) {
		blocks.push(blankBlock(type));
		await tick();
		container.lastElementChild?.querySelector('input:not([type=file]),textarea')?.focus();
	}

	async function format(event, block, marker) {
		const input = event.currentTarget.parentElement.nextElementSibling;
		const { selectionStart: start, selectionEnd: end, value } = input;
		const selection = value.slice(start, end) || 'text';
		const result = value.slice(0, start) + marker + selection + marker + value.slice(end);
		if (result.length > input.maxLength) return;
		block.text = result;
		await tick();
		input.focus();
		input.setSelectionRange(start + marker.length, start + marker.length + selection.length);
	}
</script>

<div class="stack" bind:this={container}>
	{#each blocks as block, index (block)}
		{@const name = types[block.type]}
		{@const list = block.type === 'steps' || block.type === 'bullets'}
		<section class="rounded-xl border border-gray-200 p-4 space-y-3" class:bg-amber-50={block.type === 'warning'}>
			<div class="row">
				<h3 class="font-semibold text-sm"><span class="mr-2 text-gray-500">{index + 1}</span> {name}</h3>
				<ItemActions bind:items={blocks} {index} kind="block" canCopy={blocks.length < limits.blocks}/>
			</div>
			{#if block.type === 'heading'}
				<input class="input" maxlength="200" aria-label="Heading" bind:value={block.text} placeholder="Section heading"/>
			{:else if Object.hasOwn(textTypes, block.type)}
				<div>
					<div class="flex flex-wrap gap-1 border border-b-0 border-gray-300 bg-gray-50 p-1 rounded-t-lg items-center">
						<button class="tool font-bold" type="button" aria-label="Bold" title="Bold" onclick={e => format(e, block, '**')}>B</button>
						<button class="tool italic" type="button" aria-label="Italic" title="Italic" onclick={e => format(e, block, '*')}>I</button>
						<button class="tool font-mono" type="button" aria-label="Code" title="Code" onclick={e => format(e, block, '`')}>&lt;/&gt;</button>
						{#if list}<span class="text-xs text-gray-600 ml-2">One item per line</span>{/if}
					</div>
					<textarea class="input !mt-0 rounded-t-none leading-6" rows={block.type === 'text' ? 6 : 3}
						aria-label={block.type === 'text' ? 'Lesson text' : name} maxlength="30000" bind:value={block.text}
						placeholder={list ? 'Enter the first item…' : 'Write your ' + name.toLowerCase() + '…'}></textarea>
				</div>
			{:else}
				{#if !block.file}
					{@const video = block.type === 'video'}
					<label class="field">{video ? 'YouTube or video URL' : 'HTTPS URL'}
						<input type="url" maxlength="1500" bind:value={block.url} placeholder={video ? 'https://www.youtube.com/watch?v=…' : 'https://'}/>
					</label>
					{#if block.url && !validResource(block.url)}
						<p class="text-sm text-red-800">Use an HTTPS address without credentials to save.</p>
					{:else if video}
						{#if youtubeEmbed(block.url)}
							<p class="notice" role="status">YouTube video recognized. Use Preview course to check playback.</p>
						{:else if block.url && !/\.(webm|mp4|mov)([?#]|$)/i.test(block.url)}
							<p class="muted">This link will open in a new tab. To embed YouTube, paste a link to a single video.</p>
						{:else}
							<p class="muted">Paste a YouTube watch, share or Shorts link to embed a video. Direct MP4, WebM and MOV links also play inline.</p>
						{/if}
					{/if}
				{/if}
				{#if uploads[block.type]}
					{@const spec = uploads[block.type]}
					<div class="space-y-2">
						{#if block.file}
							<div class="row">
								<a class="textlink break-all" href={mediaSource(block)} target="_blank" rel="noreferrer">{block.filename} ↗</a>
								<button class="textlink text-red-800" type="button" onclick={() => { delete block.file; delete block.filename; }}>Remove file</button>
							</div>
						{/if}
						<label class="field">{block.file ? 'Replace file' : 'Or upload ' + (block.type === 'image' ? 'an ' : 'a ') + name.toLowerCase()}
							<input type="file" accept={spec.extensions.map(ext => '.' + ext).join(',')}
								class="file:border-0 file:rounded-lg file:py-2 file:px-3 file:mr-3 file:bg-gray-100 file:font-semibold file:cursor-pointer"
								onchange={e => { upload(block, e.currentTarget.files[0]); e.currentTarget.value = ''; }}/>
						</label>
						<p class="muted">{spec.extensions.join(', ').toUpperCase()} · Up to {spec.mib} MiB</p>
					</div>
				{/if}
				{#if block.type === 'image'}
					<label class="field">Alt text<input maxlength="500" bind:value={block.alt} placeholder="What does this image show?"/></label>
				{:else if block.type === 'video'}
					<p class="muted">Use captioned videos and check that the owner allows embedding.</p>
				{/if}
				<label class="field">Link text (optional)<input maxlength="300" bind:value={block.label} placeholder="Open {name.toLowerCase()}"/></label>
			{/if}
		</section>
	{/each}
</div>
<div class="rounded-xl border border-dashed border-gray-300 p-4 bg-gray-50">
	<p class="eyebrow mb-3">{blocks.length < limits.blocks ? 'Add content' : '60 block limit reached'}</p>
	<div class="flex flex-wrap gap-2">
		{#each Object.entries(types) as [type, name]}
			<button class="secondary !py-1.5 !px-3" type="button" disabled={blocks.length >= limits.blocks} onclick={() => add(type)}>+ {name}</button>
		{/each}
	</div>
</div>

<style>
	.tool { @apply h-7 min-w-8 rounded text-sm hover:bg-gray-200; }
</style>
