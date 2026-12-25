<script>
	import { onMount, tick } from 'svelte';
	import { EditorState, TextSelection } from 'prosemirror-state';
	import { EditorView } from 'prosemirror-view';
	import { keymap } from 'prosemirror-keymap';
	import { history, undo, redo } from 'prosemirror-history';
	import { baseKeymap, chainCommands, setBlockType, toggleMark } from 'prosemirror-commands';
	import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
	import { addColumnAfter, addColumnBefore, addRowAfter, addRowBefore, columnResizing,
		deleteColumn, deleteRow, deleteTable, goToNextCell, isInTable, mergeCells, splitCell,
		tableEditing, toggleHeader, toggleHeaderCell } from 'prosemirror-tables';
	import 'prosemirror-tables/style/tables.css';
	import 'prosemirror-view/style/prosemirror.css';
	import './lesson-page.css';
	import { ancestor, continueBelow, insertBlock, insertTable, resizeMedia, toggleCallout } from '../lesson-commands.js';
	import { mediaLayout, pageSchema as schema, pageDocument, tableLimits } from '../lesson-page.js';
	import { fieldContent, quizField } from '../quiz.js';
	import { blankBlock, limits, mediaSource, uploads, youtubeEmbed } from '../course-content.js';

	let { blocks = $bindable(), value = $bindable(), upload, label, limit, actions,
		placeholder = 'Write your lesson here…' } = $props();
	const compact = $derived(!!label);
	const length = $derived(compact ? fieldContent(value).text.trim().length : 0);
	let expanded = $state(false);
	const { nodes, marks } = schema;
	const styles = { paragraph:'Paragraph', heading:'Heading', subheading:'Subheading' };
	const tableTools = [
		['Rows', [['Insert above',addRowBefore],['Insert below',addRowAfter],['Toggle header row',toggleHeader('row')],['Delete row',deleteRow]]],
		['Columns', [['Insert left',addColumnBefore],['Insert right',addColumnAfter],['Toggle header column',toggleHeader('column')],['Delete column',deleteColumn]]],
		['Cells', [['Merge cells',mergeCells],['Split cell',splitCell],['Toggle header cell',toggleHeaderCell]]]
	];
	const tools = [['bold','Bold','B'],['italic','Italic','I'],['underline','Underline','U'],['strike','Strikethrough','S'],['code','Inline code','</>']];
	let mount, view = $state.raw(), panel = $state();
	// Choice numbering can change without remounting the ProseMirror view.
	$effect(() => {
		if (view && label && view.dom.getAttribute('aria-label') !== label)
			view.setProps({attributes:{...view.props.attributes,'aria-label':label}});
	});
	let editorState = $state.raw();
	let draft = $state(null);
	let file = $state.raw();
	let editPosition = $state(), attachment = $state.raw(), linkRange = $state.raw();
	let error = $state('');
	const callout = $derived(editorState && ancestor(editorState.selection,nodes.note,nodes.warning));
	const inTable = $derived(editorState && isInTable(editorState));
	const documents = $derived(blocks?.filter(b => b.type === 'document'));
	const blockType = $derived(editorState?.selection.$from.parent.type.name);
	const style = $derived(styles[blockType] ? blockType : 'paragraph');
	const activeMarks = $derived(editorState?.storedMarks ?? editorState?.selection.$from.marks() ?? []);
	const spec = $derived(uploads[draft?.type]);

	function persist(doc, attachments = documents) {
		if (compact) value = quizField(doc.toJSON());
		else blocks = [{ type:'page', doc:doc.toJSON() }, ...attachments];
	}

	function run(command) {
		view.focus();
		command(view.state,view.dispatch,view);
	}

	function setStyle(event) {
		const select = event.currentTarget;
		run(setBlockType(nodes[select.value]));
		select.value = style;
	}

	function listAt(selection) {
		return ancestor(selection,nodes.bullet_list,nodes.ordered_list);
	}

	function list(type) {
		const current = listAt(editorState.selection);
		if (!current) run(wrapInList(type));
		else if (current.type === type) run(liftListItem(nodes.list_item));
		else {
			view.dispatch(editorState.tr.setNodeMarkup(current.pos,type));
			view.focus();
		}
	}

	onMount(() => {
		const initial = compact ? [typeof value === 'object' && value ? value : {type:'text',text:value ?? ''}] : blocks;
		const page = pageDocument($state.snapshot(initial),compact);
		if (compact && page.content.at(-1).type === 'media') page.content.push({type:'paragraph'});
		const doc = schema.nodeFromJSON(page);
		editorState = EditorState.create({
			doc, selection:TextSelection.findFrom(doc.resolve(0),1,true),
			plugins:[history(),columnResizing({cellMinWidth:tableLimits.minWidth,defaultCellMinWidth:tableLimits.minWidth}),keymap({
				'Mod-z':undo,'Mod-y':redo,'Shift-Mod-z':redo,
				'Mod-b':toggleMark(marks.bold),'Mod-i':toggleMark(marks.italic),'Mod-u':toggleMark(marks.underline),
				'Mod-k':() => { open('link'); return true; },
				Enter:splitListItem(nodes.list_item),'Mod-Enter':continueBelow,
				Tab:chainCommands(sinkListItem(nodes.list_item),goToNextCell(1)),
				'Shift-Tab':chainCommands(liftListItem(nodes.list_item),goToNextCell(-1)),
				'Shift-Enter':(s,dispatch) => { dispatch(s.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView()); return true; }
			}),keymap(baseKeymap),tableEditing()]
		});
		view = new EditorView(mount,{
			state:editorState, attributes:{class:'lesson-page',role:'textbox','aria-label':label || 'Lesson page',
				'aria-multiline':'true','data-placeholder':placeholder},
			dispatchTransaction(tr) {
				editorState = view.state.apply(tr);
				view.updateState(editorState);
				if (tr.docChanged) persist(editorState.doc);
			},
			handleDOMEvents:{pointerdown:resizeMedia},
			handleClickOn(_view,_pos,node,position) {
				if (node.type !== nodes.media) return false;
				open(node.attrs.resource.type,node.attrs.resource,position);
				return true;
			},
			handlePaste(_view,event) {
				const url = event.clipboardData?.getData('text/plain')?.trim();
				if (!url || /\s/.test(url) || !youtubeEmbed(url)) return false;
				run(insertBlock(nodes.media.create({resource:{...blankBlock('video'),url}})));
				return true;
			}
		});
		return () => view.destroy();
	});

	// Expand a cursor inside an existing link to edit the whole link without
	// replacing the rest of the paragraph or changing its other text styles.
	function selectedLink() {
		const { $from: startPoint, from, to } = editorState.selection;
		const mark = marks.link.isInSet(startPoint.marks());
		let start = from, end = to;
		if (mark && from === to) {
			while (start > startPoint.start() && editorState.doc.rangeHasMark(start-1,start,mark)) start--;
			while (end < startPoint.end() && editorState.doc.rangeHasMark(end,end+1,mark)) end++;
		}
		return {from:start,to:end,href:mark?.attrs.href || '',label:editorState.doc.textBetween(start,end,' ')};
	}

	async function open(type, resource, position) {
		error = '';
		file = null;
		editPosition = position;
		attachment = type === 'document' ? resource : null;
		linkRange = type === 'link' && !resource ? selectedLink() : null;
		draft = resource ? {...resource} : blankBlock(type);
		if (type === 'table') draft = {type,rows:3,columns:3,header:true};
		if (type === 'image' || type === 'video') Object.assign(draft,mediaLayout(draft));
		if (linkRange) {
			draft.url = linkRange.href;
			draft.label = linkRange.label;
		}
		await tick();
		panel.querySelector('input')?.focus();
		panel.scrollIntoView({block:'nearest'});
	}

	async function close() {
		draft = null;
		await tick();
		if (!view.isDestroyed) view.focus();
	}

	function remove() {
		if (attachment) persist(editorState.doc,documents.filter(d => d !== attachment));
		else if (linkRange) view.dispatch(editorState.tr.removeMark(linkRange.from,linkRange.to,marks.link));
		else if (editPosition != null) view.dispatch(editorState.tr.delete(editPosition,editPosition+1));
		close();
	}

	async function apply() {
		error = '';
		if (draft.type === 'table') {
			run(insertTable(draft.rows,draft.columns,draft.header));
			close();
			return;
		}
		if (draft.type === 'image' && !draft.alt.trim()) {
			error = 'Describe this image for screen readers.';
			return;
		}
		if (file) {
			const uploaded = blankBlock(draft.type);
			await upload(uploaded,file);
			if (!uploaded.file) return;
			Object.assign(draft,{file:uploaded.file,filename:uploaded.filename,url:''});
		}
		if (!mediaSource(draft)) {
			error = 'Enter an HTTPS link without credentials' + (spec ? ' or choose a file.' : '.');
			return;
		}
		const resource = $state.snapshot(draft);
		if (resource.type === 'document') {
			persist(editorState.doc,attachment ? documents.map(d => d === attachment ? resource : d) : [...documents,resource]);
		} else if (linkRange) {
			const {from,to,label} = linkRange;
			const text = resource.label.trim() || resource.url;
			const tr = editorState.tr;
			if (text !== label) tr.insertText(text,from,to);
			tr.addMark(from,from+text.length,marks.link.create({href:resource.url.trim()}));
			view.dispatch(tr);
		} else run(insertBlock(nodes.media.create({resource}),editPosition));
		close();
	}
</script>

<div class="space-y-1.5 min-w-0" class:compact>
	{#if compact}
		<div class="flex items-center flex-wrap gap-x-3 gap-y-1 text-sm">
			<h3 class="field mr-auto">{label}</h3>
			<button type="button" class="quick" aria-expanded={expanded} disabled={!!draft}
				onclick={() => { expanded = !expanded; view.focus(); }}>
				<span aria-hidden="true" class="font-serif font-bold">Aa</span> Format
			</button>
			<button type="button" class="quick" disabled={!!draft} onclick={() => open('image')}>
				<svg aria-hidden="true" viewBox="0 0 20 20" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="1.6">
					<rect x="2" y="3" width="16" height="14" rx="2"/><circle cx="7" cy="8" r="1.5"/><path d="m3 15 4-4 3 3 4-5 4 5"/>
				</svg> Image
			</button>
			{@render actions?.()}
		</div>
	{:else}
		<h3 class="field">Lesson page</h3>
	{/if}
	<div class="rounded-xl border border-gray-300 focus-within:border-gray-500">
		{#if !compact || expanded}
			<div class="rounded-t-xl border-b bg-gray-50 p-2 flex items-center gap-1 flex-wrap" role="group" aria-label={compact ? label+' formatting' : 'Lesson formatting'} inert={!!draft}>
				<select class="rounded-md text-sm border-gray-300 py-1.5 pl-2 pr-7" aria-label="Paragraph style" value={style}
					onchange={setStyle}>
					{#each Object.entries(styles) as [key, label]}<option value={key}>{label}</option>{/each}
				</select>
				{#each tools as [key, label, icon]}
					<button type="button" class="tool" aria-label={label} title={label} aria-pressed={!!marks[key].isInSet(activeMarks)}
						onmousedown={event => event.preventDefault()} onclick={() => run(toggleMark(marks[key]))}>
						<span class:font-bold={key === 'bold'} class:italic={key === 'italic'} class:underline={key === 'underline'}
							class:line-through={key === 'strike'} class:font-mono={key === 'code'}>{icon}</span>
					</button>
				{/each}
				{#each [[nodes.bullet_list,'Bullet list','•'],[nodes.ordered_list,'Numbered list','1.']] as [type, label, icon]}
					<button type="button" class="tool" title={label} aria-label={label}
						aria-pressed={!!editorState && listAt(editorState.selection)?.type === type} onclick={() => list(type)}>{icon} ☰</button>
				{/each}
				<button type="button" class="tool" aria-label="Divider" title="Divider" onclick={() => run(insertBlock(nodes.divider.create()))}>―</button>
				<button type="button" class="tool" aria-label="Undo" title="Undo" onclick={() => run(undo)}>↶</button>
				<button type="button" class="tool" aria-label="Redo" title="Redo" onclick={() => run(redo)}>↷</button>
				<div class="flex flex-wrap gap-1 items-center border-t pt-1 w-full">
					{#each [[nodes.note,'Note'],[nodes.warning,'Safety warning']] as [type, label]}
						<button type="button" class="tool" aria-pressed={callout?.type === type}
							onclick={() => run(toggleCallout(type))}>{label}</button>
					{/each}
					<span class="mx-1 border-l h-5" aria-hidden="true"></span>
					{#each ['link','image','video','table'] as type}
						<button type="button" class="tool capitalize" onclick={() => open(type)}>{type}</button>
					{/each}
				</div>
			</div>
		{/if}
		{#if (inTable || callout) && !draft && (!compact || expanded)}
			<div class="flex flex-wrap gap-2 items-center px-3 py-2 border-b bg-gray-50" role="group" aria-label="Block tools">
				{#if inTable}
					{#each tableTools as [label, actions]}
						<select class="rounded-md text-sm border-gray-300 py-1 pl-2 pr-6" aria-label={label}
							onchange={e => {
								const select = e.currentTarget;
								const command = actions[select.selectedIndex-1][1];
								select.selectedIndex = 0;
								run(command);
							}}>
							<option disabled selected>{label}</option>
							{#each actions as [name, command]}
								<option disabled={!command(editorState)}>{name}</option>
							{/each}
						</select>
					{/each}
					<button type="button" class="tool text-red-800" disabled={!deleteTable(editorState)} onclick={() => run(deleteTable)}>Delete table</button>
				{/if}
				<button type="button" class="tool ml-auto" title="Ctrl or Cmd + Enter" onclick={() => run(continueBelow)}>Continue below ↓</button>
			</div>
		{/if}
		{#if draft}
			<form class="stack p-4 bg-gray-50 border-b" bind:this={panel} onsubmit={e => { e.preventDefault(); apply(); }}>
				<div class="row">
					<strong class="capitalize">{attachment || editPosition != null || linkRange?.href ? 'Edit' : 'Add'} {draft.type}</strong>
					<button type="button" class="textlink" onclick={close}>Cancel</button>
				</div>
				{#if draft.type === 'table'}
					<div class="flex flex-wrap items-center gap-4">
						<label class="field">Rows<input type="number" required min="1" max={tableLimits.rows} bind:value={draft.rows}/></label>
						<label class="field">Columns<input type="number" required min="1" max={tableLimits.columns} bind:value={draft.columns}/></label>
						<label class="flex items-center gap-2 text-sm"><input type="checkbox" bind:checked={draft.header}/> Header row</label>
					</div>
				{:else}
					{#if draft.file}
						<div class="row">
							<a class="textlink break-all" href={mediaSource(draft)} target="_blank" rel="noreferrer">{draft.filename} ↗</a>
							<button type="button" class="textlink" onclick={() => {delete draft.file; delete draft.filename;}}>Use a link</button>
						</div>
					{:else}
						<label class="field">{draft.type === 'video' ? 'YouTube or video URL' : 'HTTPS URL'}
							<input type="url" disabled={!!file} maxlength="1500" bind:value={draft.url} placeholder="https://"/>
						</label>
					{/if}
					{#if spec}
						<label class="field">{draft.file ? 'Replace file' : 'Or upload a file'}
							<input type="file" class="block text-sm my-2 w-full" accept={spec.extensions.map(ext => '.'+ext).join(',')}
								onchange={e => file = e.currentTarget.files[0]}/>
							<span class="muted">{spec.extensions.join(', ').toUpperCase()} · Up to {spec.mib} MiB</span>
						</label>
					{/if}
					{#if draft.type === 'image'}
						<label class="field">Alt text<input required maxlength="500" bind:value={draft.alt} placeholder="What does this image show?"/></label>
					{:else if draft.type === 'video'}
						<p class="muted">{youtubeEmbed(draft.url) ? 'YouTube video recognized.' : 'YouTube and direct MP4, WebM and MOV videos play inline. Other URLs open in a new tab.'}</p>
					{/if}
					<label class="field">{linkRange ? 'Link text' : 'Display label (optional)'}<input maxlength="300" bind:value={draft.label}/></label>
					{#if draft.type === 'image' || draft.type === 'video'}
						<div class="flex flex-wrap items-end gap-4">
							<div class="grow min-w-32">
								<label class="flex items-center justify-between gap-2 text-sm font-medium">Width (%)
									<input class="w-20 text-sm py-1 rounded-md border-gray-300" required type="number" min="10"
										max={draft.wrap ? 80 : 100} bind:value={draft.width}/>
								</label>
								<input aria-label="Media width" class="w-full block mt-2" type="range" min="10" max={draft.wrap ? 80 : 100} bind:value={draft.width}/>
							</div>
							<fieldset>
								<legend class="field mb-1">Alignment</legend>
								<div class="flex p-0.5 rounded-lg border bg-white">
									{#each ['left','center','right'] as side}
										<button type="button" class="tool capitalize" aria-pressed={draft.align === side}
											onclick={() => { draft.align = side; if (side === 'center') draft.wrap = false; }}>{side}</button>
									{/each}
								</div>
							</fieldset>
							{#if draft.type === 'image'}
								<label class="text-sm font-medium flex items-center gap-2 py-2">
									<input type="checkbox" checked={draft.wrap} onchange={e => {
										draft.wrap = e.currentTarget.checked;
										if (draft.wrap && draft.align === 'center') draft.align = 'left';
										if (draft.wrap && draft.width > 80) draft.width = 40;
									}}/> Wrap text around image
								</label>
							{/if}
						</div>
					{/if}
				{/if}
				{#if error}<p role="alert" class="problem">{error}</p>{/if}
				<div class="row">
					{#if attachment || editPosition != null || linkRange?.href}
						<button type="button" class="caution" onclick={remove}>Remove {draft.type}</button>
					{/if}
					<button class="action ml-auto">{attachment || editPosition != null || linkRange?.href ? 'Apply changes' : 'Insert '+draft.type}</button>
				</div>
			</form>
		{/if}
		<div class="editor" bind:this={mount} inert={!!draft}></div>
	</div>
	{#if length > limit}
		<p role="alert" class="problem">Shorten this field to {limit} characters to save. It currently has {length}.</p>
	{:else if !compact}
		<p class="muted">Drag the side handle to resize media. Select it to adjust alignment or image wrapping. Paste a YouTube link to embed it.</p>
	{/if}
</div>
{#if !compact}
	<section class="stack" inert={!!draft}>
		<div class="row">
			<h3 class="font-semibold text-sm">Attachments</h3>
			<button type="button" class="secondary" disabled={documents.length >= limits.blocks-1} onclick={() => open('document')}>+ Attach document</button>
		</div>
		{#each documents as doc}
			<div class="row text-sm">
				<a href={mediaSource(doc)} target="_blank" rel="noreferrer" class="textlink break-all">{doc.label || doc.filename || doc.url || 'Document'} ↗</a>
				<button type="button" class="secondary" onclick={() => open('document',doc)}>Edit attachment</button>
			</div>
		{/each}
	</section>
{/if}

<style>
	.quick { @apply flex items-center gap-1 text-gray-600 text-sm font-medium hover:text-gray-950 rounded-md px-1.5 h-7 hover:bg-gray-100; }
	.quick[aria-expanded=true] { @apply text-gray-950 bg-gray-100; }
	.compact .editor :global(.ProseMirror) { @apply min-h-12 py-2.5 px-3 text-sm; max-height:50vh; }
	.compact .editor :global(.page-media figcaption) { @apply truncate text-xs; }
	.tool { @apply min-w-8 rounded-md px-2 h-8 font-medium text-sm hover:bg-gray-200; }
	.tool[aria-pressed=true] { @apply bg-gray-200 text-gray-950 ring-1 ring-inset ring-gray-300; }
	.editor :global(.ProseMirror) { @apply min-h-72 p-5 outline-none; max-height:65vh; overflow-y:auto; }
	.editor :global(.ProseMirror:has(> p:only-child > br:only-child))::before {
		content: attr(data-placeholder);
		@apply text-gray-400 pointer-events-none absolute;
	}
	.editor :global(.page-media) { @apply bg-gray-50 rounded-lg cursor-pointer; }
	.editor :global(.page-media:hover) { outline:2px solid var(--primary-color); }
	.editor :global(.page-media > [data-resize]) {
		@apply absolute top-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow;
		background:var(--primary-color); width:12px; height:34px; right:-6px;
		pointer-events:auto; cursor:ew-resize; touch-action:none;
	}
	.editor :global(.page-media[data-align=right] > [data-resize]) { left:-6px; right:auto; }
	.editor :global(.page-media > *) { pointer-events:none; }
</style>
