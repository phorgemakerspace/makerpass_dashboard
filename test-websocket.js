import WebSocket from 'ws';

const { MAKERPASS_API_KEY, MAKERPASS_DEVICE_ID, MAKERPASS_RFID, MAKERPASS_WS_URL } = process.env;
if (!MAKERPASS_API_KEY || !MAKERPASS_DEVICE_ID) {
	console.error('Set MAKERPASS_API_KEY and MAKERPASS_DEVICE_ID for a test reader.');
	process.exit(1);
}

const ws = new WebSocket(MAKERPASS_WS_URL || 'ws://localhost:3000/ws');
ws.on('open', () => ws.send(JSON.stringify({
	type: 'device_auth',
	device_id: MAKERPASS_DEVICE_ID,
	api_key: MAKERPASS_API_KEY
})));

ws.on('message', data => {
	const message = JSON.parse(data);
	console.log('Reader response:', message.type, message.reason || message.message || '');
	if (message.type === 'auth_success' && MAKERPASS_RFID) {
		ws.send(JSON.stringify({ type: 'rfid_scan', device_id: MAKERPASS_DEVICE_ID, rfid_code: MAKERPASS_RFID }));
	} else if (message.type === 'ping') {
		ws.send(JSON.stringify({ type: 'pong' }));
	} else {
		if (['auth_error', 'error'].includes(message.type)) process.exitCode = 1;
		ws.close();
	}
});

ws.on('error', error => {
	console.error('WebSocket error:', error.message);
	process.exitCode = 1;
});
