// Explicit list so new admin routes remain protected by default.
export const publicPages = new Set([
	'/learning','/learning/[course]','/learning/files/[file]','/learning/studio','/learning/studio/[course]',
	'/account/setup/[token]','/job/[resource_id]','/use/[resource_id]','/community','/community/[id]','/pass/[code]','/account','/unsubscribe/[token]']);
