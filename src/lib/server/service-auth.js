import { timingSafeEqual } from 'node:crypto';
export function authorized(request, secret) {
	if (!secret || secret.length < 32) return false;
	const received = Buffer.from(request.headers.get('authorization') || '');
	const expected = Buffer.from('Bearer ' + secret);
	return received.length === expected.length && timingSafeEqual(received, expected);
}
