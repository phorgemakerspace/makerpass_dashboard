// Unsynced legacy records retain their existing local access decision.
export function membershipAllowsAccess(member) {
	return !member.subscription_status || ['active', 'trialing'].includes(member.subscription_status);
}

export function accessLabel(member) {
	if (member.archived_at) return 'Archived';
	if (!member.enabled) return 'On hold';
	if (!membershipAllowsAccess(member)) return 'Billing hold';
	if (member.approval_pending) return 'Awaiting approval';
	if (member.needs_waiver) return 'Waiver required';
	if (member.assigned && !member.has_password) return 'Setup required';
	if (member.assigned && !member.has_waiver_policy) return 'Waiver unavailable';
	if (member.assigned && !member.trained) return 'Training required';
	if (!member.qr_assigned) return 'No QR access';
	return 'Enabled';
}

export function billingLabel(member) {
	if (!member.customer_id) return 'Local';
	if (member.cancel_at_period_end) return 'Ending';
	const status = member.subscription_status?.replaceAll('_', ' ');
	return status ? status[0].toUpperCase() + status.slice(1) : 'Needs sync';
}
