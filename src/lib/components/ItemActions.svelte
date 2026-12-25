<script>
	let { items = $bindable(), index, kind, canCopy = true, prepareCopy, select, fallback = 'details' } = $props();
	const label = $derived(kind + ' ' + (index + 1));

	function move(offset) {
		const [item] = items.splice(index, 1);
		items.splice(index + offset, 0, item);
	}
	function duplicate() {
		const copy = $state.snapshot(items[index]);
		prepareCopy?.(copy);
		if (copy.title) copy.title = ('Copy of ' + copy.title).slice(0, 140);
		items.splice(index + 1, 0, copy);
		select?.(items[index + 1]);
	}
	function remove() {
		if (!confirm('Remove ' + label + ' and its contents from this draft?')) return;
		// The parent derives the current module from the selected lesson.
		// Capture the destination before removal invalidates that selection.
		const next = items[index + 1] || items[index - 1] || fallback;
		items.splice(index, 1);
		select?.(next);
	}
</script>

<div class="flex flex-wrap items-center gap-1">
	<button type="button" aria-label="Move {label} up" title="Move up" disabled={!index} onclick={() => move(-1)}>
		<svg aria-hidden="true" viewBox="0 0 20 20"><path d="M5 11l5-5 5 5"/></svg>
	</button>
	<button type="button" aria-label="Move {label} down" title="Move down" disabled={index === items.length - 1} onclick={() => move(1)}>
		<svg aria-hidden="true" viewBox="0 0 20 20"><path d="M5 8l5 5 5-5"/></svg>
	</button>
	<button type="button" aria-label="Duplicate {label}" disabled={!canCopy} onclick={duplicate}>Duplicate</button>
	<button type="button" aria-label="Remove {label}" class="text-red-800" onclick={remove}>Remove</button>
</div>

<style>
	button { @apply rounded-md text-xs font-semibold px-2 h-8 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed; }
	svg { @apply w-4 h-4 fill-none stroke-current stroke-2; }
</style>
