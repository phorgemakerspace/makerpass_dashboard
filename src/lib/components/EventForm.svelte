<script>
	import { DateTime } from 'luxon';
	export let event = null;
	export let timezone;
	const local = date => date ? DateTime.fromISO(date, { zone: timezone }).toFormat("yyyy-MM-dd'T'HH:mm") : '';
</script>

<form method="POST" action={event ? '?/edit' : '?/create'} class="stack mt-5">
	<div class="grid sm:grid-cols-2 gap-4">
		<label class="field">Title<input name="title" required maxlength="140" value={event?.title || ''} /></label>
		<label class="field">Format
			<select name="kind">
				{#each ['Event','Class','Workshop'] as kind}<option selected={kind === event?.kind}>{kind}</option>{/each}
			</select>
		</label>
		<label class="field">Location<input name="location" required maxlength="200" value={event?.location || ''} /></label>
		<label class="field">Instructor or host<input name="instructor" maxlength="120" value={event?.instructor || ''} /></label>
		<label class="field">Starts<input type="datetime-local" name="start" required value={local(event?.starts_at)} /></label>
		<label class="field">Ends<input type="datetime-local" name="end" required value={local(event?.ends_at)} /></label>
		<label class="field">Seats<input name="capacity" type="number" min="1" max="100000" required value={event?.capacity || 20} /></label>
		<label class="field">Ticket price (USD)<input name="price" type="number" step="0.01" min="0" max="999999.99" required value={event ? event.price / 100 : 0} /></label>
	</div>
	<label class="field">Description and preparation<textarea name="description" rows="4" maxlength="6000" value={event?.description || ''}></textarea></label>
	<div class="row">
		<p class="muted">Times use {timezone}. Set the price to zero for free registration.</p>
		<button class="action">{event ? 'Save event' : 'Create draft'}</button>
	</div>
</form>
