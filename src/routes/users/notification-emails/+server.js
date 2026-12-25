import { json } from '@sveltejs/kit';
import { notificationEmails } from '$lib/server/notifications.js';

// The /users routes require an administrator session in hooks.server.js.
export function GET() {
	return json({emails: notificationEmails()});
}
