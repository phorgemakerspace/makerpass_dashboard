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
	qr_required: 'Scan the code on the controller',
	session_active: 'You already have a session on this machine',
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

// Both physical credentials and signed-in members use the same start policy.
function denial(resource, user, active, method, ending = false) {
	if (!resource) return 'invalid_resource';
	if (resource.manual_usage) return 'manual_tracking';
	if (resource.qr_access && method === 'rfid') return 'qr_required';
	if (!resource.qr_access && method === 'qr') return 'invalid_resource';
	if (!resource.enabled) return 'resource_disabled';
	if (!user) return 'invalid_rfid';
	if (!user.enabled || user.archived_at) return 'user_disabled';
	if (!membershipAllowsAccess(user)) return 'subscription_inactive';
	if (!permissionDb.hasAccess(user.id,resource.id)) return 'access_not_permitted';
	if (!ending) {
		if (needsWaiver(user.id)) return 'waiver_required';
		if (resource.type === 'machine' && needsTraining(user.id,resource.id)) return 'training_required';
	}
	if (active && active.user_id !== user.id) return 'machine_in_use';
	if (active && method === 'qr') return 'session_active';
	return null;
}

export function phoneDecision(resource, user) {
	const active = resource?.type === 'machine' ? logDb.getActiveSession(resource.id) : null;
	const reason = denial(resource,user,active,'qr');
	return { granted: !reason, reason, message: messages[reason] || 'Access granted' };
}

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

		const active = resource?.type === 'machine' ? logDb.getActiveSession(resource.id) : null;
		const reason = denial(resource,user,active,'rfid',manageSession && active?.user_id === user?.id);
		if (reason) return record(false,reason);
		if (resource.type === 'machine') {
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
