<script>
	let { outline, active, select, preview, busy } = $props();
	let open = $state(false);
	let nav = $state();
	let menu = $state();

	// For long courses, keep the selected row in the menu's own scroll area.
	$effect(() => {
		const row = menu.querySelector('[data-position="' + active.position + '"]');
		if (!row || (!open && !menu.clientHeight)) return;
		const group = row.closest('details');
		if (group) group.open = true;
		if (open && nav.getBoundingClientRect().bottom > window.innerHeight)
			nav.scrollIntoView({ block: 'nearest' });
		const bounds = menu.getBoundingClientRect();
		const item = row.getBoundingClientRect();
		if (item.top < bounds.top || item.bottom > bounds.bottom)
			menu.scrollTop += item.top - bounds.top - bounds.height / 2;
	});
</script>

{#snippet chevron()}
	<svg aria-hidden="true" class="size-4 shrink-0 chevron" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2">
		<path d="m5 8 5 5 5-5"/>
	</svg>
{/snippet}

{#snippet entry(step)}
	<button type="button" class="step" data-position={step.position}
		aria-current={active === step ? 'step' : undefined} disabled={step.locked || busy}
		onclick={() => { open = false; select(step); }}>
		<span class="size-5 shrink-0 grid place-items-center mt-px">
			{#if step.locked}
				<svg aria-hidden="true" class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
					<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>
				</svg>
				<span class="sr-only">Locked</span>
			{:else if step.complete}
				<span aria-hidden="true" class="size-5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-center">✓</span>
				<span class="sr-only">Completed</span>
			{:else if step.kind === 'lesson'}
				<span class="number whitespace-nowrap rounded-full ring-1 ring-inset ring-gray-300 text-xs text-center leading-5 min-w-5 px-0.5">{step.index+1}</span>
			{:else}
				<svg aria-hidden="true" class="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
					{#if step.kind === 'overview'}
						<path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/>
					{:else}
						<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 2h6v4H9zM8 13l3 3 5-6"/>
					{/if}
				</svg>
			{/if}
		</span>
		<span>{step.title}
			{#if step.quizId}
				<span class="block text-xs font-normal">{step.passing ? step.passing+'% to pass' : 'Answer all questions'}</span>
			{/if}
		</span>
	</button>
{/snippet}

<nav bind:this={nav} class="panel !p-0 sticky top-2 lg:top-5 z-[1] scroll-mb-3 print:hidden" aria-label="Course outline">
	<div class="p-4 lg:p-5">
		<div class="row">
			<h2 class="subheading hidden lg:block">Course outline</h2>
			<button type="button" class="lg:hidden -my-2 py-2 flex items-center gap-2 font-semibold" aria-expanded={open}
				aria-controls="course-menu" onclick={() => open = !open}>
				{open ? 'Hide outline' : 'Course outline'} {@render chevron()}
			</button>
			<span class="text-xs font-medium text-gray-600">
				{#if preview}Preview{:else if outline.certified}Certified{:else}{outline.completed} / {outline.activities} steps{/if}
			</span>
		</div>
		{#if !preview}
			<progress class="block w-full h-1.5 mt-3 rounded-full overflow-hidden accent-[var(--primary-color)]" aria-label="Lessons and quizzes completed" value={outline.completed} max={outline.activities}></progress>
		{/if}
	</div>
	<div id="course-menu" bind:this={menu} class="overflow-y-auto divide-y border-t max-h-[65dvh] lg:max-h-[calc(100dvh-9rem)] {open ? '' : 'hidden lg:block'}">
		<div class="py-1.5">{@render entry(outline.overview)}</div>
		{#each outline.groups as group, i}
			<details open={active.module === i || (i === 0 && active.kind === 'overview')}>
				<summary class="flex gap-3 justify-between items-center px-5 py-3.5 hover:bg-gray-50">
					<span class="min-w-0">
						<span class="block eyebrow mb-0.5">Module {i+1}</span>
						<span class="block text-sm">{group.title}</span>
					</span>
					<span class="flex items-center gap-2 text-gray-500 text-xs font-medium shrink-0">
						{#if !preview}{group.done}/{group.items.length}{/if}
						{@render chevron()}
					</span>
				</summary>
				<div class="pb-2">
					{#each group.items as step}{@render entry(step)}{:else}<p class="muted px-5">No lessons yet</p>{/each}
				</div>
			</details>
		{/each}
		{#if outline.finish.length}
			<div class="py-2">{#each outline.finish as step}{@render entry(step)}{/each}</div>
		{/if}
	</div>
</nav>

<style>
	progress { appearance: none; background: #e5e7eb; }
	progress::-webkit-progress-bar { background: #e5e7eb; }
	progress::-webkit-progress-value { background: var(--primary-color); }
	progress::-moz-progress-bar { background: var(--primary-color); }
	summary::-webkit-details-marker { display: none; }
	details[open] .chevron, [aria-expanded="true"] .chevron { transform: rotate(180deg); }
	.step {
		@apply w-full flex items-start gap-3 py-2.5 pr-4 pl-5 text-left text-sm text-gray-700;
	}
	.step:disabled { @apply text-gray-500; }
	.step:enabled:hover { @apply bg-gray-50; }
	.step[aria-current] {
		@apply font-semibold text-gray-900;
		box-shadow: inset 3px 0 var(--primary-color);
		background: color-mix(in srgb, var(--primary-color) 9%, white);
	}
	.step[aria-current] .number {
		background: var(--primary-color);
		color: white;
		box-shadow: none;
	}
	.step:focus-visible, summary:focus-visible { outline-offset: -3px; }
</style>
