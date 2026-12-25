import { jobDuration } from '$lib/utils.js';
import { error, fail, redirect } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { missingTraining } from '$lib/server/training.js';
import { phoneDecision } from '$lib/access.js';
import { resourceDb } from '$lib/database.js';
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
	if (machine?.static_access && (!machine.manual_usage || event.url.searchParams.get('log') !== '1' ||
		!phoneDecision(machine,member).granted))
		redirect(303,'/use/'+encodeURIComponent(machine.resource_id));
	if (!machine?.manual_usage || !machine.enabled || machine.type !== 'machine') error(404, 'Job logging unavailable.');
	const missing = missingTraining(member.id, machine.id);
	return {
		controlled:!!machine.qr_access, machine: machine.name, name: member.name, key: machine.resource_id, missing,
		requestId: missing.length ? null : randomUUID()
	};
}

export const actions = {
	default: async event => {
		const form = await event.request.formData();
		const member = operator(event);
		const duration = jobDuration(form.get('hours'), form.get('minutes'), form.get('days'));
		if (duration.error) return fail(400, duration);
		if (!submitJob(event.params.resource_id, member.id, form))
			return fail(400, { error: 'Job unavailable, invalid or already submitted. Check with staff before retrying.' });
		return duration;
	}
};
