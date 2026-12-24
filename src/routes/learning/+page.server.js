import { learner } from '$lib/server/learning-routes.js';
import { catalog } from '$lib/server/lms.js';

export function load({ cookies }) {
	const member = learner(cookies);
	return { ...catalog(member.id), name: member.name };
}
