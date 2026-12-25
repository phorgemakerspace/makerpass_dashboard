// qr_access means there is a controller. static_access opts into button
// activation. Existing manual-only machines retain their original behavior.
export function resourceMode(resource) {
	if (resource.static_access) return resource.manual_usage ? 'both' : 'static';
	return resource.manual_usage ? 'manual' : 'qr';
}

export function modeLabel(resource) {
	return {
		qr: 'Rotating QR', static: 'Static QR · access',
		manual: 'Static QR · job log', both: 'Static QR · access + job log'
	}[resourceMode(resource)];
}

export function accessMethodLabel(method) {
	return method === 'static_qr' ? 'Static QR' : method === 'qr' ? 'Rotating QR' : 'Legacy';
}

export function modeFields(type, mode) {
	if (!['qr','static','both','manual'].includes(mode)) return null;
	const manual = mode === 'manual' || mode === 'both';
	if (manual && type !== 'machine') return null;
	return {
		manual_usage: Number(manual), qr_access: Number(mode !== 'manual'),
		static_access: Number(mode === 'static' || mode === 'both')
	};
}
