import { error, fail, redirect } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { getDb, resourceDb } from '$lib/database.js';
import { portalSession } from '$lib/server/portal.js';
import { submitJob } from '$lib/server/jobs.js';

function operator({ cookies, params }) {
	const session = portalSession(cookies);
	if (!session) redirect(303, '/account?machine=' + encodeURIComponent(params.resource_id));
	if (!session.member) error(403, 'Sign in with the email on your membership to log a job.');
	return session.member;
}

export function load(event) {
	const member = operator(event);
	const machine = resourceDb.getByResourceId(event.params.resource_id);
	if (!machine?.manual_usage || !machine.enabled || machine.type !== 'machine') error(404, 'Job logging unavailable.');
	const missing = getDb().prepare(`SELECT course,title,EXISTS(SELECT 1 FROM courses c WHERE c.course=machine_training.course AND c.status='published') available FROM machine_training
		WHERE member_id=? AND resource_id=? AND trained=0 ORDER BY title`).all(member.id,machine.id);
	return {
		machine: machine.name, name: member.name, key: machine.resource_id, missing,
		requestId: missing.length ? null : randomUUID()
	};
}

export const actions = {
	default: async event => {
		const form = await event.request.formData();
		const member = operator(event);
		if (!submitJob(event.params.resource_id, member.id, form))
			return fail(400, { error: 'Job unavailable, invalid or already submitted. Check with staff before retrying.' });
		return { minutes: Number(form.get('minutes')) };
	}
};
