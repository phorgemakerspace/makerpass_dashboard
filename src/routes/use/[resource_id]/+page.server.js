import { onboardingStatus } from '$lib/server/onboarding.js';
import { error, fail, redirect } from '@sveltejs/kit';
import { adminDb, getDb, resourceDb } from '$lib/database.js';
import { phoneDecision } from '$lib/access.js';
import { portalSession } from '$lib/server/portal.js';
import { missingTraining } from '$lib/server/training.js';
import { acceptsScan, qrAccess } from '$lib/server/qr-access.js';

export function load({ cookies, params, url, request, isDataRequest, setHeaders }) {
	setHeaders({ 'x-frame-options':'DENY' });
	const key = params.resource_id;
	const code = acceptsScan(request.headers, isDataRequest) ? url.searchParams.get('code') : null;
	const session = portalSession(cookies);
	if (!session) {
		// Keep the short-lived scan out of the login URL. Signing in never extends it.
		if (qrAccess.expiry(key,code)) cookies.set('display_scan',key+'.'+code,{
			path:'/account',httpOnly:true,secure:url.protocol === 'https:',sameSite:'lax',maxAge:30
		});
		else cookies.delete('display_scan',{path:'/account'});
		redirect(303, '/account?display='+encodeURIComponent(key));
	}
	const user = session.member;
	if (!user) error(403,'Sign in with your membership email to access this resource.');
	const resource = resourceDb.getByResourceId(key);
	if (resource?.manual_usage && !resource.qr_access) redirect(303,'/job/'+encodeURIComponent(key));
	if (!resource?.qr_access) error(404,'QR access unavailable.');
	const last = getDb().prepare(`SELECT id,session_start,session_end FROM access_logs
		WHERE user_id=? AND resource_id=? AND access_method IN ('qr','static_qr') AND session_start IS NOT NULL
		ORDER BY id DESC LIMIT 1`).get(user.id,resource.id);
	const decision = phoneDecision(resource,user);
	const prerequisites = ['waiver_required','training_required'].includes(decision.reason);
	const entry = prerequisites && resource.type === 'door' && onboardingStatus(user.id);
	const missing = prerequisites && resource.type === 'machine' ? missingTraining(user.id,resource.id) : [];
	if (entry?.door_id === resource.id && !entry.trained)
		missing.push({course:entry.course,title:entry.title,available:entry.available});
	return {
		staticAccess:!!resource.static_access, manual:!!resource.manual_usage,
		key, name:resource.name, kind:resource.type, category:resource.category,
		online:qrAccess.online(key), member:user.name, timezone:adminDb.getTimezone(),
		code:!resource.static_access && decision.granted && qrAccess.expiry(key,code) ? code : null,
		now:Date.now(), last, decision, missing
	};
}

export const actions = {
	default: async ({ request, cookies, params }) => {
		const form = await request.formData();
		const member = portalSession(cookies)?.member;
		if (!member) return fail(403,{ error:'Sign in as a member and scan again.' });
		const result = await qrAccess.execute(params.resource_id,member.id,{
			operation:form.get('operation'),code:form.get('code'),sessionId:Number(form.get('session'))
		});
		return result.error ? fail(409,result) : result;
	}
};
