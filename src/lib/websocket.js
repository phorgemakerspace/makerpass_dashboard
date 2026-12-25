import { WebSocketServer } from 'ws';
import { qrAccess } from './server/qr-access.js';

export function initControllers(server) {
	const sockets = new WebSocketServer({server, path:'/ws', perMessageDeflate:false, maxPayload:16384});
	sockets.on('connection', ws => {
		const timeout = setTimeout(() => ws.terminate(),10000);
		ws.on('close', () => clearTimeout(timeout));
		ws.on('error', () => ws.terminate());
		ws.on('message', raw => {
			try {
				const message = JSON.parse(raw);
				if (ws.qrKey) return qrAccess.receive(ws,message);
				if (message?.type !== 'qr_auth') return ws.close(1008,'Controller authentication required');
				qrAccess.connect(ws,message);
				if (ws.qrKey) clearTimeout(timeout);
				else ws.close(1008,'Controller authentication failed');
			} catch {
				ws.close(1007,'Invalid controller message');
			}
		});
	});
	return sockets;
}
