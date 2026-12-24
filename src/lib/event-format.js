export const price = cents => cents ? '$' + (cents / 100).toFixed(2) : 'Free';
export const remaining = event => event.capacity - event.booked - event.reserved;
export function when(iso, zone, options = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) {
	return new Date(iso).toLocaleString('en-US', { timeZone: zone, ...options });
}
