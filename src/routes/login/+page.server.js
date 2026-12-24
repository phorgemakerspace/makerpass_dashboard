import { fail, redirect } from '@sveltejs/kit';
import { adminDb, sessionDb, sessionLifetime } from '$lib/database.js';

export const actions = {
	default: async ({ request, cookies, url }) => {
		const data = await request.formData();
		const username = data.get('username');
		const password = data.get('password');

		if (!username || !password) {
			return fail(400, { error: 'Username and password are required' });
		}

		const admin = await adminDb.verifyLogin(username, password);
		
		if (!admin) {
			return fail(401, { error: 'Invalid username or password' });
		}

		// Set session cookie
		cookies.set('session', sessionDb.create(admin.id), {
			path: '/',
			httpOnly: true,
			secure: url.protocol === 'https:',
			sameSite: 'strict',
			maxAge: sessionLifetime
		});

		throw redirect(303, '/');
	}
};
