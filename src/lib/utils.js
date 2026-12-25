/**
 * Utility functions for the MakerPass Dashboard
 */

/**
 * Format a timestamp to a human-readable date and time string
 * @param {string|number|Date} timestamp - The timestamp to format
 * @returns {string} Formatted date and time string
 */
export function formatDateTime(timestamp) {
	return new Date(timestamp).toLocaleString();
}

/**
 * Format duration in minutes to a human-readable string
 * @param {number} minutes - Duration in minutes
 * @returns {string} Formatted duration string
 */
export function formatDuration(minutes) {
	if (!minutes) return '0 minutes';
	
	const hours = Math.floor(minutes / 60);
	const mins = minutes % 60;
	
	if (hours === 0) return mins === 1 ? '1 minute' : `${mins} minutes`;
	if (mins === 0) return hours === 1 ? '1 hour' : `${hours} hours`;
	return `${hours}h ${mins}m`;
}

// Slicers can report days, total hours or just minutes. Store one minute total.
export function jobDuration(hours, minutes, days) {
	const h = hours ?? '';
	const m = minutes ?? '';
	const d = days ?? '';
	if (![d, h, m].every(value => typeof value === 'string' && /^[0-9]*$/.test(value)))
		return { error: 'Enter whole numbers for the job time.' };
	if ((Number(d) > 0 || Number(h) > 0) && Number(m) > 59)
		return { error: 'Use 0–59 minutes with days or hours, or enter total minutes alone.' };
	const total = (Number(d) * 24 + Number(h)) * 60 + Number(m);
	if (!Number.isSafeInteger(total)) return { error: 'This job time is too large to record.' };
	if (total < 1) return { error: 'Enter at least 1 minute.' };
	return { minutes: total };
}
