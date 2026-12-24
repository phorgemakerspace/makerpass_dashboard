import { json } from '@sveltejs/kit';

// Retired launch tokens can never award a certificate.
export function POST() {
	return json({ error: 'Learning is now part of MakerPass. Visit /learning.' }, { status: 410 });
}
