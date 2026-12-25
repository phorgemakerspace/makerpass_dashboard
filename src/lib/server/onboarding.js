import { getDb, permissionDb } from '../database.js';
import { EventProblem } from './events.js';
import { queueWelcome } from './welcome.js';

export function onboardingPolicy() {
	return getDb().prepare('SELECT * FROM onboarding_policy WHERE id=1').get();
}

export function savePolicy(form) {
	const door = Number(form.get('door')) || null;
	const course = form.get('course') || null;
	const approval = Number(form.has('approval'));
	const db = getDb();
	return db.transaction(() => {
		if (!!door !== !!course) throw new EventProblem('Choose both a front door and a safety course, or leave both blank.');
		if (door && !db.prepare("SELECT 1 FROM resources WHERE id=? AND type='door' AND qr_access=1").get(door))
			throw new EventProblem('Choose a rotating QR door.');
		if (course && !db.prepare("SELECT 1 FROM courses WHERE course=? AND status='published'").get(course))
			throw new EventProblem('Choose a published safety course.');
		db.prepare('UPDATE onboarding_policy SET door_id=?,course=?,approval=? WHERE id=1').run(door,course,approval);
		return { message:'Onboarding settings saved for new signups.' };
	}).immediate();
}

// Run in the Stripe reconciliation transaction. Snapshot the signup policy so a
// later renewal, bulk sync or settings edit cannot restore revoked permissions.
export function enrollSubscriber(member, status, signup) {
	const db = getDb();
	if (member.archived_at) return;
	if (signup) {
		db.prepare(`INSERT OR IGNORE INTO member_onboarding(member_id,door_id,course,approval_pending)
			SELECT ?,door_id,course,approval FROM onboarding_policy WHERE id=1`).run(member.id);
	}
	if (!['active','trialing'].includes(status)) return;
	const enrollment = db.prepare(`UPDATE member_onboarding SET activated_at=CURRENT_TIMESTAMP
		WHERE member_id=? AND activated_at IS NULL RETURNING *`).get(member.id);
	if (!enrollment) return;
	if (enrollment.door_id) permissionDb.grant(member.id,enrollment.door_id);
	queueWelcome(member.id,process.env.ORIGIN,'stripe');
	db.prepare("INSERT INTO member_activity(user_id,action,details) VALUES(?,'Onboarding started',?)")
		.run(member.id,[enrollment.course || 'No automatic door assignment',enrollment.approval_pending ? 'Manager approval required' : 'Automatic approval'].join(' · '));
}

export function onboardingStatus(id) {
	return getDb().prepare('SELECT * FROM onboarding_status WHERE member_id=?').get(id);
}

export function approveMember(id) {
	const db = getDb();
	return db.transaction(() => {
		const changed = db.prepare(`UPDATE member_onboarding SET approval_pending=0
			WHERE member_id=? AND approval_pending=1 AND EXISTS (
				SELECT 1 FROM users WHERE id=? AND archived_at IS NULL)`).run(id,id);
		if (!changed.changes) throw new EventProblem('No pending approval for this member.');
		db.prepare("INSERT INTO member_activity(user_id,action,details) VALUES(?,'Manager approved membership','Other access requirements still apply')").run(id);
		return {message:'Membership approved.'};
	}).immediate();
}
