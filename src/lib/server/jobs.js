import { needsTraining } from '../access.js';
import { getDb, resourceDb } from '../database.js';

export function submitJob(resourceId, memberId, form) {
	const minutes = Number(form.get('minutes'));
	const note = String(form.get('note') || '').trim();
	const key = String(form.get('request_id'));
	if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440 || note.length > 300 || !/^[0-9a-f-]{36}$/.test(key))
		return false;
	const db = getDb();
	return db.transaction(() => {
		const machine = resourceDb.getByResourceId(resourceId);
		if (!memberId || !machine?.manual_usage || needsTraining(memberId, machine.id)) return false;
		const created = db.prepare(`INSERT INTO machine_jobs(resource_id,member_id,minutes,note,submitted_at,request_id)
			SELECT r.id,u.id,?,?,?,? FROM resources r JOIN users u ON u.id=?
			WHERE r.resource_id=? AND r.type='machine' AND r.manual_usage=1 AND r.enabled=1 AND u.archived_at IS NULL
			ON CONFLICT(request_id) DO NOTHING`).run(minutes,note,new Date().toISOString(),key,memberId,resourceId);
		return !!created.changes;
	}).immediate();
}

export function recentJobs(id) {
	return getDb().prepare(`SELECT j.id,j.minutes,j.note,j.submitted_at,j.voided_at,u.name
		FROM machine_jobs j JOIN users u ON u.id=j.member_id WHERE j.resource_id=? ORDER BY j.id DESC LIMIT 50`).all(id);
}
