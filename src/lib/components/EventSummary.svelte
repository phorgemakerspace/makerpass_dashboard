<script>
	import { when } from '$lib/event-format.js';
	export let event;
	export let timezone;
	const clock = { hour: 'numeric', minute: '2-digit' };
	const date = { year: 'numeric', month: 'short', day: 'numeric' };
	$: start = event.starts_at;
	$: end = event.ends_at;
	$: overnight = when(start, timezone, date) !== when(end, timezone, date);
</script>

<div class="flex items-start gap-3 sm:gap-5 min-w-0">
	<div class="shrink-0 w-14 sm:w-16 overflow-hidden rounded-lg border border-gray-200 text-center bg-white" aria-hidden="true">
		<div class="bg-primary text-white uppercase text-xs font-bold tracking-wider py-1">{when(start, timezone, { month: 'short' })}</div>
		<div class="font-bold text-2xl py-1">{when(start, timezone, { day: 'numeric' })}</div>
	</div>
	<div class="min-w-0 space-y-1">
		<div class="flex gap-2 items-center flex-wrap"><span class="eyebrow">{event.kind}</span><slot /></div>
		<h2 class="subheading break-words">{event.title}</h2>
		<p class="muted">
			<time datetime={start}>{when(start, timezone, { weekday: 'short', ...date })}<span class="hidden sm:inline mx-1.5">·</span><br class="sm:hidden"/>{when(start, timezone, clock)}</time>
			– <time datetime={end}>{when(end, timezone, { ...(overnight ? date : {}), ...clock, timeZoneName: 'short' })}</time>
		</p>
		<p class="muted break-words">{event.location}</p>
	</div>
</div>
