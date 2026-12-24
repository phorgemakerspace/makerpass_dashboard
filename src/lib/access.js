import { membershipAllowsAccess } from './membership.js';
import { getDb, resourceDb, userDb, permissionDb, logDb } from './database.js';

export function needsWaiver(id) {
	return !!getDb().prepare('SELECT 1 FROM pending_waivers WHERE member_id=? AND required=1').get(id);
}

export function needsTraining(memberId, resourceId) {
	return !!getDb().prepare('SELECT 1 FROM machine_training WHERE member_id=? AND resource_id=? AND trained=0')
		.get(memberId, resourceId);
}

const messages = {
	invalid_resource: 'Resource not found',
	waiver_required: 'Required waiver incomplete',
	training_required: 'Required machine training incomplete',
	manual_tracking: 'This machine uses QR job tracking',
	resource_disabled: 'Resource is currently disabled',
	invalid_rfid: 'Unknown RFID card',
	user_disabled: 'User account is currently disabled',
	subscription_inactive: 'Membership subscription is inactive',
	access_not_permitted: 'Access not granted for this resource',
	machine_in_use: 'Machine is in use by another user'
};

// HTTP readers perform a straight access check. WebSocket machines also
// toggle the caller's session. Keep the decision and its audit record atomic.
export function scanCard(resourceId, card, { manageSession = false } = {}) {
	return evaluateCard(resourceId, card, manageSession, false);
}

// Admin preview checks eligibility only. Never toggle an interlock or write a scan.
export function previewCard(resourceId, card) {
	const result = evaluateCard(resourceId, card, false, true);
	return { granted: result.type === 'access_granted', reason: result.message };
}

function evaluateCard(resourceId, card, manageSession, preview) {
	const rfid = typeof card === 'string' ? card.trim().toUpperCase() : '';
	return getDb().transaction(() => {
		const resource = resourceDb.getByResourceId(resourceId);
		// Stripe imports use TEMP placeholders until a real card is assigned.
		const user = /^[0-9A-F]{8}$/.test(rfid) ? userDb.getByRfid(rfid) : null;

		function record(success, reason) {
			if (resource && !preview) {
				logDb.create({
					user_id: user?.id, user_name: user?.name, resource_id: resource.id,
					rfid, success, reason: messages[reason] || 'Access granted'
				});
			}
			return { type: success ? 'access_granted' : 'access_denied', reason, message: messages[reason], user: user?.name };
		}

		if (!resource) return record(false, 'invalid_resource');
		if (resource.manual_usage) return record(false, 'manual_tracking');
		if (!resource.enabled) return record(false, 'resource_disabled');
		if (!user) return record(false, 'invalid_rfid');
		if (!user.enabled || user.archived_at) return record(false, 'user_disabled');
		if (!membershipAllowsAccess(user)) return record(false, 'subscription_inactive');
		if (!permissionDb.hasAccess(user.id, resource.id)) return record(false, 'access_not_permitted');

		// Changes to requirements apply to the next start, never the operator's stop scan.
		const active = resource.type === 'machine' ? logDb.getActiveSession(resource.id) : null;
		if (!(manageSession && active?.user_id === user.id)) {
			if (needsWaiver(user.id)) return record(false, 'waiver_required');
			if (resource.type === 'machine' && needsTraining(user.id, resource.id)) return record(false, 'training_required');
		}

		if (resource.type === 'machine') {
			if (active && active.user_id !== user.id) return record(false, 'machine_in_use');
			if (manageSession) {
				if (active) {
					logDb.endSession(active.id, resource.id, user.id);
					return { type: 'session_ended', user: user.name, session_id: active.id };
				}
				const result = logDb.startSession(user.id, resource.id, rfid);
				return { type: 'session_started', user: user.name, session_id: result.lastInsertRowid };
			}
		}
		return record(true, 'granted');
	}).immediate();
}
