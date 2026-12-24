import { fail, redirect } from '@sveltejs/kit';
import { activate, passwordError, pendingInvite } from '$lib/server/accounts.js';
import { setPortalCookie } from '$lib/server/portal.js';

export function load({ params }) {
	return { email: pendingInvite(params.token)?.email };
}

export const actions = {
	default: async ({ params, request, cookies, url }) => {
		const data = await request.formData();
		const problem = passwordError(data);
		if (problem) return fail(400, { error: problem });
		const session = await activate(params.token,data.get('password'));
		if (!session) return fail(400, { error: 'Link unavailable. Request a new link from staff.' });
		setPortalCookie(cookies,url,session);
		redirect(303, '/account');
	}
};
