import { getDb, resourceDb, userDb } from '../database.js';
import { needsTraining, phoneDecision } from '../access.js';
import { EventProblem } from './events.js';
import { logActivity } from './members.js';

export function memberTraining(id, staff = false) {
	const fields = staff ? '*' : 'machine,title,course,trained,expires_at';
	return getDb().prepare('SELECT ' + fields + ' FROM machine_training WHERE member_id=? ORDER BY machine,title').all(id);
}

export function missingTraining(memberId, resourceId) {
	return getDb().prepare(`SELECT course,title,EXISTS(SELECT 1 FROM courses c WHERE c.course=machine_training.course AND c.status='published') available FROM machine_training
		WHERE member_id=? AND resource_id=? AND trained=0 ORDER BY title`).all(memberId,resourceId);
}

export function machineTraining(resource) {
	if (resource.type !== 'machine') return null;
	const db = getDb();
	const requirements = db.prepare('SELECT id,title,course FROM machine_requirements WHERE resource_id=? ORDER BY id').all(resource.id);
	const members = db.prepare(`SELECT u.id,u.name,u.email FROM users u
		WHERE u.archived_at IS NULL AND (? OR EXISTS (
			SELECT 1 FROM user_resources p WHERE p.user_id=u.id AND p.resource_id=?
		)) ORDER BY u.name COLLATE NOCASE`).all(resource.manual_usage, resource.id);
	const records = db.prepare('SELECT * FROM machine_training WHERE resource_id=?').all(resource.id);
	const courses = db.prepare("SELECT course,title FROM courses WHERE status='published' ORDER BY title").all();
	return { manual: !!resource.manual_usage, requirements, members, records, courses };
}

export function configureTraining(machineKey, form) {
	const db = getDb();
	return db.transaction(() => {
		const machine = resourceDb.getByResourceId(machineKey);
		if (machine?.type !== 'machine') throw new EventProblem('Choose a machine.');
		const op = form.get('operation');
		if (op === 'remove') {
			const removed = db.prepare('DELETE FROM machine_requirements WHERE id=? AND resource_id=?')
				.run(Number(form.get('requirement')),machine.id);
			if (!removed.changes) throw new EventProblem('Requirement changed. Refresh and try again.');
			return { message: 'Training requirement removed.' };
		}
		const course = String(form.get('course') || '').trim();
		const catalog = db.prepare('SELECT title,status FROM courses WHERE course=?').get(course);
		if (catalog && catalog.status !== 'published') throw new EventProblem('Publish the course before requiring it.');
		if (!catalog && form.get('catalog') === 'yes') throw new EventProblem('Choose a published course.');
		const title = catalog?.title || String(form.get('title') || '').trim();
		if (op !== 'add' || !/^[a-z0-9_-]{1,80}$/.test(course) || !title || title.length > 140)
			throw new EventProblem('Enter a title and the exact LMS course ID using lowercase letters, numbers, hyphens or underscores.');
		const added = db.prepare('INSERT OR IGNORE INTO machine_requirements(resource_id,course,title) VALUES(?,?,?)')
			.run(machine.id,course,title);
		if (!added.changes) throw new EventProblem('This course is already required.');
		return { message: 'Training requirement added.' };
	}).immediate();
}

// Route scope is authoritative. The form cannot target another member or machine.
export function updateTraining(scope, form) {
	const db = getDb();
	return db.transaction(() => {
		const id = scope.memberId ?? Number(form.get('member'));
		const key = scope.machineKey ?? form.get('machine');
		const person = db.prepare(`SELECT u.name,r.name machine,r.id resource_id,r.manual_usage,r.enabled
			FROM users u JOIN resources r ON r.manual_usage=1 OR EXISTS (
				SELECT 1 FROM user_resources p WHERE p.user_id=u.id AND p.resource_id=r.id
			)
			WHERE u.id=? AND u.archived_at IS NULL AND r.resource_id=? AND r.type='machine'`).get(id,key);
		if (!person) throw new EventProblem('Assign this machine to a current member first.');
		const op = form.get('operation');
		if (op === 'preview') {
			if (person.manual_usage) {
				const granted = !!person.enabled && !needsTraining(id,person.resource_id);
				const decision = !person.enabled ? 'Machine disabled' : granted ? 'Job logging allowed' : 'Training required';
				return { preview: { member: id, granted, decision } };
			}
			const result = phoneDecision(resourceDb.getById(person.resource_id),userDb.getById(id));
			return { preview:{member:id, granted:result.granted, decision:result.granted ? 'Eligible to scan' : result.message} };
		}
		const row = db.prepare('SELECT * FROM machine_training WHERE member_id=? AND resource_id=? AND requirement_id=?')
			.get(id,person.resource_id,Number(form.get('requirement')));
		if (!row) throw new EventProblem('Training requirement changed. Refresh and try again.');
		const note = String(form.get('note') || '').trim();
		if (note.length > 300) throw new EventProblem('Keep the training note under 300 characters.');
		let label;
		if (op === 'approve' && !row.trained) {
			const days = db.prepare('SELECT valid_days FROM courses WHERE course=?').get(row.course)?.valid_days || 0;
			db.prepare(`INSERT INTO training_signoffs(requirement_id,member_id,note,expires_at)
				VALUES(?,?,?,datetime('now',?)) ON CONFLICT(requirement_id,member_id) DO UPDATE SET
				note=excluded.note,signed_at=CURRENT_TIMESTAMP,expires_at=excluded.expires_at`)
				.run(row.requirement_id,id,note,days ? '+' + days + ' days' : null);
			label = 'Training verified by staff';
		} else if (op === 'revoke' && row.signoff_id && row.signoff_id === Number(form.get('signoff'))) {
			db.prepare('DELETE FROM training_signoffs WHERE id=?').run(row.signoff_id);
			label = 'Staff training approval removed';
		} else throw new EventProblem('Training status changed. Refresh and review it.');
		logActivity(id,label,[row.machine,key,row.title,row.course,note].filter(Boolean).join(' · '));
		return { message: label + ' · ' + person.name + ' · ' + row.machine };
	}).immediate();
}
