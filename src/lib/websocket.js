import { WebSocketServer } from 'ws';
import { qrAccess } from './server/qr-access.js';
import { scanCard } from './access.js';
import { adminDb, resourceDb, logDb } from './database.js';

class RFIDWebSocketServer {
	constructor() {
		this.wss = null;
		this.devices = new Map(); // resourceId -> { ws, lastHeartbeat, status }
		this.admins = new Set(); // admin WebSocket connections
	}

	init(server) {
		this.wss = new WebSocketServer({ 
			server,
			path: '/ws',
			// IoT-friendly WebSocket settings
			perMessageDeflate: false, // Disable compression to reduce CPU load
			clientTracking: true,
			maxPayload: 1024 * 16 // 16KB max payload (sufficient for RFID data)
		});

		this.wss.on('connection', (ws, request) => {
			const clientIP = request.socket.remoteAddress;
			console.log(`New WebSocket connection from ${clientIP}`);
			
			ws.on('message', (data) => {
				try {
					const message = JSON.parse(data);
					this.handleMessage(ws, message);
				} catch (error) {
					ws.send(JSON.stringify({ 
						type: 'error', 
						message: 'Invalid JSON message' 
					}));
				}
			});

			ws.on('close', (code, reason) => {
				console.log(`WebSocket closed from ${clientIP}: code=${code}, reason=${reason?.toString()}`);
				this.handleDisconnect(ws);
			});

			ws.on('error', (error) => {
				console.error(`WebSocket error from ${clientIP}:`, error);
			});

			// Set up connection monitoring
			ws.isAlive = true;
			ws.on('pong', () => {
				ws.isAlive = true;
			});
		});

		// Heartbeat check every 2 minutes (IoT-friendly)
		setInterval(() => {
			this.checkHeartbeats();
		}, 120000); // 2 minutes

		// Send ping to devices every 5 minutes to keep connection alive
		setInterval(() => {
			this.sendPingsToDevices();
		}, 300000); // 5 minutes

		console.log('WebSocket server initialized');
	}

	handleMessage(ws, message) {
		try {
			if (ws.qrKey) return qrAccess.receive(ws,message);
			switch (message.type) {
				case 'qr_auth':
					qrAccess.connect(ws,message);
					break;
				case 'auth_device':
				case 'device_auth': // Support both formats for compatibility
					this.authenticateDevice(ws, message);
					break;
				case 'auth_admin':
				case 'admin_auth': // Support both formats for compatibility
					this.authenticateAdmin(ws, message);
					break;
				case 'heartbeat':
				case 'ping': // Support ping/pong for compatibility
				case 'pong': // Handle pong responses from devices
					this.handleHeartbeat(ws, message);
					break;
				case 'rfid_scan':
					this.handleRFIDScan(ws, message);
					break;
				case 'session_end':
					this.handleSessionEnd(ws, message);
					break;
				case 'status_update':
					this.handleStatusUpdate(ws, message);
					break;
				default:
					console.log('Unknown message type:', message.type);
					ws.send(JSON.stringify({ 
						type: 'error', 
						message: `Unknown message type: ${message.type}` 
					}));
			}
		} catch (error) {
			console.error('Error in handleMessage:', error);
			ws.send(JSON.stringify({ 
				type: 'error', 
				message: 'Internal server error' 
			}));
		}
	}

	authenticateDevice(ws, message) {
		const { api_key, resource_id, device_id } = message;
		const resourceId = resource_id || device_id; // Support both parameter names
		
		// Verify API key
		const admin = adminDb.verifyApiKey(api_key);
		if (!admin) {
			ws.send(JSON.stringify({ 
				type: 'auth_error', 
				message: 'Invalid API key' 
			}));
			return;
		}

		// Verify resource exists
		const resource = resourceDb.getByResourceId(resourceId);
		if (!resource || resource.manual_usage || resource.qr_access) {
			ws.send(JSON.stringify({ 
				type: 'auth_error', 
				message: 'Invalid resource ID' 
			}));
			return;
		}

		// A reconnect replaces the previous socket. Its delayed close event
		// must not mark the new connection offline.
		if (ws.isDevice && ws.resourceId !== resourceId) this.handleDisconnect(ws);
		const previous = this.devices.get(resourceId);
		if (previous && previous.ws !== ws) previous.ws.close(1000, 'Device reconnected');

		this.devices.set(resourceId, {
			ws,
			resourceId: resource.id,
			lastHeartbeat: Date.now(),
			status: 'online'
		});

		// Update resource status in database
		resourceDb.updateConnectionStatus(resourceId, 'online');

		ws.resourceId = resourceId;
		ws.isDevice = true;

		ws.send(JSON.stringify({ 
			type: 'auth_success',
			device_id: resourceId, // Include for compatibility
			resource_id: resourceId,
			resource_name: resource.name,
			enabled: Boolean(resource.enabled),
			require_card_present: Boolean(resource.require_card_present),
			resource: {
				id: resource.id,
				resource_id: resource.resource_id,
				name: resource.name,
				type: resource.type,
				enabled: Boolean(resource.enabled),
				require_card_present: Boolean(resource.require_card_present)
			}
		}));

		console.log(`Device authenticated: ${resourceId} (${resource.name})`);
		console.log(`Connection timeout set to 15 minutes, server pings every 5 minutes`);

		// Notify admins of device connection
		this.broadcastToAdmins({
			type: 'device_status',
			resource_id: resourceId,
			status: 'online'
		});
	}

	authenticateAdmin(ws, message) {
		const { api_key } = message;
		
		const admin = adminDb.verifyApiKey(api_key);
		if (!admin) {
			ws.send(JSON.stringify({ 
				type: 'auth_error', 
				message: 'Invalid API key' 
			}));
			return;
		}

		this.admins.add(ws);
		ws.isAdmin = true;

		ws.send(JSON.stringify({ 
			type: 'auth_success',
			admin: {
				id: admin.id,
				username: admin.username
			}
		}));

		// Send current device statuses
		const deviceStatuses = Array.from(this.devices.entries()).map(([resourceId, device]) => ({
			resource_id: resourceId,
			status: device.status
		}));

		ws.send(JSON.stringify({
			type: 'device_statuses',
			devices: deviceStatuses
		}));

		console.log(`Admin authenticated: ${admin.username}`);
	}

	handleHeartbeat(ws, message) {
		if (this.isCurrentDevice(ws)) {
			const device = this.devices.get(ws.resourceId);
			if (device) {
				device.lastHeartbeat = Date.now();
				console.log(`Heartbeat received from device: ${ws.resourceId}`);
			}
		}
		
		// Mark connection as alive for ping/pong monitoring
		ws.isAlive = true;
		
		// Support both heartbeat_ack and pong responses
		const responseType = message.type === 'ping' ? 'pong' : 'heartbeat_ack';
		ws.send(JSON.stringify({ type: responseType }));
	}

	isCurrentDevice(ws) {
		return ws.isDevice && this.devices.get(ws.resourceId)?.ws === ws;
	}

	handleRFIDScan(ws, message) {
		if (!this.isCurrentDevice(ws)) {
			ws.send(JSON.stringify({ type: 'error', message: 'Not authenticated as device' }));
			return;
		}

		const resource_id = ws.resourceId;
		const result = scanCard(resource_id, message.rfid || message.rfid_code, { manageSession: true });
		if (result.type === 'session_started' || result.type === 'session_ended') {
			ws.send(JSON.stringify(result));
			this.broadcastToAdmins({ ...result, resource_id });
			return;
		}

		const success = result.type === 'access_granted';
		ws.send(JSON.stringify(success
			? { type: result.type, user: result.user, user_name: result.user }
			: { type: result.type, reason: result.message }));
		this.broadcastToAdmins({
			type: 'access_event', resource_id, user: result.user, success, reason: result.message
		});
	}

	handleSessionEnd(ws, message) {
		if (!this.isCurrentDevice(ws)) {
			ws.send(JSON.stringify({ type: 'error', message: 'Not authenticated as device' }));
			return;
		}

		const session_id = Number(message.session_id);
		const device = this.devices.get(ws.resourceId);
		if (resourceDb.getById(device.resourceId)?.qr_access || !Number.isSafeInteger(session_id) || session_id <= 0 || !logDb.endSession(session_id, device.resourceId)) {
			ws.send(JSON.stringify({ type: 'error', message: 'No matching active session' }));
			return;
		}
		const event = { type: 'session_ended', resource_id: ws.resourceId, session_id };
		ws.send(JSON.stringify(event));
		this.broadcastToAdmins(event);
	}

	handleStatusUpdate(ws, message) {
		if (!this.isCurrentDevice(ws)) {
			return;
		}

		this.broadcastToAdmins({
			type: 'device_status_update',
			resource_id: ws.resourceId,
			...message.status
		});
	}

	handleDisconnect(ws) {
		if (this.isCurrentDevice(ws)) {
			// Update resource status
			resourceDb.updateConnectionStatus(ws.resourceId, 'offline');
			
			// Remove from devices map
			this.devices.delete(ws.resourceId);

			// Notify admins
			this.broadcastToAdmins({
				type: 'device_status',
				resource_id: ws.resourceId,
				status: 'offline'
			});

			console.log(`Device disconnected: ${ws.resourceId}`);
		}

		if (ws.isAdmin) {
			this.admins.delete(ws);
			console.log('Admin disconnected');
		}
	}

	checkHeartbeats() {
		const now = Date.now();
		const timeout = 900000; // 15 minutes timeout (IoT-friendly)

		for (const [resourceId, device] of this.devices.entries()) {
			if (now - device.lastHeartbeat > timeout) {
				console.log(`Device timeout after ${timeout/60000} minutes: ${resourceId}`);
				device.ws.terminate();
				this.devices.delete(resourceId);
				resourceDb.updateConnectionStatus(resourceId, 'offline');
				
				this.broadcastToAdmins({
					type: 'device_status',
					resource_id: resourceId,
					status: 'offline'
				});
			}
		}
	}

	sendPingsToDevices() {
		console.log(`Sending keepalive pings to ${this.devices.size} devices`);
		for (const [resourceId, device] of this.devices.entries()) {
			if (device.ws.readyState === 1) { // WebSocket.OPEN
				try {
					device.ws.send(JSON.stringify({ type: 'ping' }));
				} catch (error) {
					console.error(`Failed to send ping to device ${resourceId}:`, error);
				}
			}
		}
	}

	broadcastToAdmins(message) {
		const messageStr = JSON.stringify(message);
		
		for (const admin of this.admins) {
			if (admin.readyState === 1) { // WebSocket.OPEN
				admin.send(messageStr);
			}
		}
	}

	// Public methods for external use
	sendToDevice(resourceId, message) {
		const device = this.devices.get(resourceId);
		if (device && device.ws.readyState === 1) {
			device.ws.send(JSON.stringify(message));
			return true;
		}
		return false;
	}

	getDeviceStatus(resourceId) {
		const device = this.devices.get(resourceId);
		return device ? device.status : 'offline';
	}

	getConnectedDevices() {
		return Array.from(this.devices.keys());
	}
}

export const rfidWebSocket = new RFIDWebSocketServer();
export default rfidWebSocket;
