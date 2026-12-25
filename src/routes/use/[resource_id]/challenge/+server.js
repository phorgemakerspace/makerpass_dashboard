import { json } from '@sveltejs/kit';
import { portalSession } from '$lib/server/portal.js';
import { displayOrigin, qrAccess } from '$lib/server/qr-access.js';

export async function POST({ params, cookies, request }) {
	// JSON requests require an explicit same-origin check, including on issue.
	const origin = displayOrigin();
	if (!origin || request.headers.get('origin') !== origin ||
		request.headers.get('content-type')?.split(';')[0] !== 'application/json')
		return json({ error:'Open this resource on MakerPass.' }, { status:403 });
	const data = await request.json().catch(() => null);
	const member = portalSession(cookies)?.member;
	if (!member) return json({ error:'Sign in as a member and scan again.' }, { status:401 });
	if (!['unlock','start'].includes(data?.operation) || !['issue','redeem'].includes(data.phase))
		return json({ error:'Invalid request.' }, { status:400 });
	const session = cookies.get('portal');
	const key = params.resource_id;
	const result = data.phase === 'issue'
		? qrAccess.challenge(key, member.id, session, data.operation)
		: await qrAccess.execute(key, member.id, { session, nonce:data.nonce, operation:data.operation });
	return json(result, { status:result.error ? 409 : 200 });
}
