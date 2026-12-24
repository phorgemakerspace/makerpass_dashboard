import { json } from '@sveltejs/kit';
import { verifyApiKey } from '$lib/auth.js';
import { scanCard } from '$lib/access.js';

export async function POST({ request }) {
	// Verify API key
	const authResult = verifyApiKey(request);
	if (!authResult.valid) {
		return json({ error: authResult.error }, { status: 401 });
	}

	// Get required headers
	const rfid = request.headers.get('X-RFID');
	const resourceId = request.headers.get('X-Resource-ID');

	if (!rfid || !resourceId) {
		return json({ error: 'Missing required headers: X-RFID and X-Resource-ID' }, { status: 400 });
	}

	try {
		const result = scanCard(resourceId, rfid);
		return json({
			status: result.type === 'access_granted' ? 'granted' : 'denied',
			reason: result.reason
		});
	} catch (error) {
		console.error('Access check error:', error);
		return json({ error: 'Internal server error' }, { status: 500 });
	}
}
