// Unsynced legacy records retain their existing local access decision.
export function membershipAllowsAccess(member) {
	return !member.subscription_status || ['active', 'trialing'].includes(member.subscription_status);
}

export function hasCard(member) {
	return /^[0-9a-f]{8}$/i.test(member.rfid);
}

export function accessLabel(member) {
	if (member.archived_at) return 'Archived';
	if (!member.enabled) return 'On hold';
	if (!membershipAllowsAccess(member)) return 'Billing hold';
	if (member.needs_waiver) return 'Waiver required';
	if (!hasCard(member)) return member.qr_assigned ? 'QR access' : 'Needs card';
	return 'Enabled';
}

export function billingLabel(member) {
	if (!member.customer_id) return 'Local';
	if (member.cancel_at_period_end) return 'Ending';
	const status = member.subscription_status?.replaceAll('_', ' ');
	return status ? status[0].toUpperCase() + status.slice(1) : 'Needs sync';
}
