import { membershipAllowsAccess } from './membership.js';
import { getDb, permissionDb, logDb } from './database.js';
import { onboardingStatus } from './server/onboarding.js';

export function needsWaiver(id) {
	return !!getDb().prepare('SELECT 1 FROM pending_waivers WHERE member_id=? AND required=1').get(id);
}

export function needsTraining(memberId, resourceId) {
	return !!getDb().prepare('SELECT 1 FROM machine_training WHERE member_id=? AND resource_id=? AND trained=0')
		.get(memberId, resourceId);
}

const messages = {
	invalid_resource: 'QR access unavailable',
	session_active: 'You already have a session on this machine',
	waiver_required: 'Required waiver incomplete',
	training_required: 'Required training incomplete',
	approval_required: 'Waiting for manager approval. You can complete your onboarding in My account.',
	setup_required: 'Create your account password to finish onboarding.',
	waiver_unavailable: 'Staff need to publish a required waiver before entry is available.',
	manual_tracking: 'This machine uses QR job tracking',
	resource_disabled: 'Resource is currently disabled',
	user_disabled: 'Member access is on hold',
	subscription_inactive: 'Membership subscription is inactive',
	access_not_permitted: 'Access not granted for this resource',
	machine_in_use: 'Machine is in use by another user'
};

function denial(resource,user) {
	if (resource?.manual_usage && !resource.qr_access) return 'manual_tracking';
	if (!resource?.qr_access) return 'invalid_resource';
	if (!resource.enabled) return 'resource_disabled';
	if (!user?.enabled || user.archived_at) return 'user_disabled';
	if (!membershipAllowsAccess(user)) return 'subscription_inactive';
	if (!permissionDb.hasAccess(user.id,resource.id)) return 'access_not_permitted';
	const onboarding = onboardingStatus(user.id);
	if (needsWaiver(user.id)) return 'waiver_required';
	if (onboarding?.door_id === resource.id) {
		if (!onboarding.has_password) return 'setup_required';
		if (!onboarding.has_waiver_policy) return 'waiver_unavailable';
		if (!onboarding.trained) return 'training_required';
	}
	if (resource.type === 'machine' && needsTraining(user.id,resource.id)) return 'training_required';
	if (onboarding?.approval_pending) return 'approval_required';
	if (resource.type === 'machine') {
		const active = logDb.getActiveSession(resource.id);
		if (active) return active.user_id === user.id ? 'session_active' : 'machine_in_use';
	}
	return null;
}

export function phoneDecision(resource,user) {
	const reason = denial(resource,user);
	return { granted: !reason, reason, message: messages[reason] || 'Access granted' };
}
