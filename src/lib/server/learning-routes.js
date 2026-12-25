import { error, redirect } from '@sveltejs/kit';
import { adminDb, getDb, sessionDb } from '../database.js';
import { portalSession } from './portal.js';
import { action } from './community.js';
import { roles, studio, editorCourse, assignRoles, createCourse, saveCourse } from './courses.js';
import { uploadPart } from './learning-files.js';
import { reviewTraining } from './lms.js';

export function learner(cookies, course) {
	const session = portalSession(cookies);
	if (!session) redirect(303, '/account?learn=' + encodeURIComponent(course || 'catalog'));
	if (!session.member) error(403, 'Learning requires a membership. Sign in with your membership email.');
	return session.member;
}

// Separate dashboard and portal entry points prevent a shared browser's admin
// session from silently elevating a learner in the member studio.
export function staff(cookies, admin) {
	if (admin) {
		if (!sessionDb.isValid(cookies.get('session'))) redirect(303,'/login');
		return { id:null, label:adminDb.getAdmin().username, admin:true, creator:true, instructor:true, base:'/training' };
	}
	const member = learner(cookies);
	const access = roles(member.id);
	if (!access.creator && !access.instructor) error(403,'Ask an administrator for a learning role.');
	return { id:member.id, label:member.name+' (#'+member.id+')', admin:false, ...access, base:'/learning/studio' };
}

export function studioLoad(admin) {
	return ({ cookies }) => studio(staff(cookies,admin));
}

export function editorLoad(admin) {
	return ({ cookies,params }) => {
		const actor = staff(cookies,admin);
		try {
			return { actor, course:editorCourse(actor,params.course) };
		} catch { error(404,'Course unavailable.'); }
	};
}

function staffAction(admin, fn) {
	return async ({cookies,request,params}) => {
		const form = await request.formData();
		const actor = staff(cookies,admin);
		return action(() => getDb().transaction(() => fn(actor,form,params)).immediate());
	};
}

export function studioActions(admin) {
	return {
		roles: staffAction(admin,assignRoles),
		review: staffAction(admin,reviewTraining),
		create: staffAction(admin,(actor,form) => ({
			location: actor.base + '/' + createCourse(actor,form.get('source'))
		}))
	};
}

export function editorActions(admin) {
	return {
		save: staffAction(admin,(actor,form,params) => saveCourse(actor,params.course,form)),
		upload: async ({ cookies, request, params }) => {
			const actor = staff(cookies,admin);
			return action(async () => uploadPart(actor, params.course, await request.formData()));
		}
	};
}
