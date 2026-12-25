import { onboardingStatus } from '$lib/server/onboarding.js';
import { error } from '@sveltejs/kit';
import { learner } from '$lib/server/learning-routes.js';
import { learnerCourse, study } from '$lib/server/lms.js';
import { action } from '$lib/server/community.js';

export function load({ cookies,params,url }) {
	const member = learner(cookies,params.course);
	const data = learnerCourse(member.id,params.course);
	if (!data) error(404,'Course unavailable. Ask staff about the training requirement.');
	const machine = url.searchParams.get('machine');
	return { ...data, onboarding: onboardingStatus(member.id)?.course === params.course, name:member.name, machine:/^[a-z0-9_-]{1,64}$/i.test(machine || '') ? machine : null };
}

export const actions = {
	default: async ({ cookies,params,request }) => {
		const form = await request.formData();
		const member = learner(cookies,params.course);
		return action(() => study(member.id,params.course,form));
	}
};
