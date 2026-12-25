// Explicit list so new admin routes remain protected by default.
export const publicPages = new Set([
	'/check-in','/check-in/scan',
	'/learning','/learning/[course]','/learning/files/[file]','/learning/studio','/learning/studio/[course]',
	'/account/setup/[token]','/job/[resource_id]','/use/[resource_id]','/use/[resource_id]/challenge','/community','/community/tickets','/community/[id]','/pass/[code]','/account','/unsubscribe/[token]']);
