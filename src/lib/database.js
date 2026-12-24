import { initializeOperations } from './operations-schema.js';
import { initializeCommunity } from './community-schema.js';
import { readLogs, countAttempts, calendarRange } from './access-log.js';
import { DateTime } from 'luxon';
import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const DB_PATH = (typeof process !== 'undefined' && process.env?.DB_PATH) || './makerpass.db';

let db;

export function getDb() {
	if (!db) {
		db = new Database(DB_PATH);
		db.pragma('journal_mode = WAL');
		initializeDatabase();
	}
	return db;
}

function initializeDatabase() {
	// Create tables
	db.exec(`
		CREATE TABLE IF NOT EXISTS users (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL,
			rfid TEXT UNIQUE NOT NULL,
			email TEXT UNIQUE NOT NULL,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP
		);

		CREATE TABLE IF NOT EXISTS resources (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			resource_id TEXT UNIQUE NOT NULL,
			name TEXT NOT NULL,
			type TEXT NOT NULL CHECK (type IN ('door', 'machine')),
			enabled BOOLEAN DEFAULT TRUE,
			connection_status TEXT DEFAULT 'offline' CHECK (connection_status IN ('online', 'offline')),
			-- Machine-specific fields (NULL for doors)
			require_card_present BOOLEAN DEFAULT FALSE,
			category TEXT,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP
		);

		CREATE TABLE IF NOT EXISTS maintenance_intervals (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			resource_id INTEGER NOT NULL,
			name TEXT DEFAULT 'Maintenance',
			description TEXT,
			interval_type TEXT NOT NULL CHECK (interval_type IN ('usage', 'time')),
			interval_value INTEGER NOT NULL, -- stored in minutes
			warning_threshold INTEGER DEFAULT 0, -- stored in minutes
			display_unit TEXT DEFAULT 'hours' CHECK (display_unit IN ('minutes', 'hours', 'days', 'weeks', 'months')),
			enabled BOOLEAN DEFAULT TRUE,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			FOREIGN KEY (resource_id) REFERENCES resources (id) ON DELETE CASCADE
		);

		CREATE TABLE IF NOT EXISTS maintenance_events (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			resource_id INTEGER NOT NULL,
			interval_id INTEGER,
			interval_name TEXT,
			maintenance_type TEXT DEFAULT 'scheduled',
			maintenance_date DATETIME DEFAULT CURRENT_TIMESTAMP,
			notes TEXT,
			performed_by INTEGER,
			FOREIGN KEY (resource_id) REFERENCES resources (id) ON DELETE CASCADE,
			FOREIGN KEY (interval_id) REFERENCES maintenance_intervals (id) ON DELETE SET NULL,
			FOREIGN KEY (performed_by) REFERENCES users (id) ON DELETE SET NULL
		);

		CREATE TABLE IF NOT EXISTS user_resources (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			user_id INTEGER NOT NULL,
			resource_id INTEGER NOT NULL,
			granted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
			FOREIGN KEY (resource_id) REFERENCES resources (id) ON DELETE CASCADE,
			UNIQUE(user_id, resource_id)
		);

		CREATE TABLE IF NOT EXISTS access_logs (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			user_id INTEGER,
			resource_id INTEGER NOT NULL,
			rfid TEXT NOT NULL,
			success BOOLEAN NOT NULL,
			access_granted BOOLEAN NOT NULL DEFAULT FALSE,
			reason TEXT NOT NULL,
			session_id TEXT,
			session_start DATETIME,
			session_end DATETIME,
			usage_minutes INTEGER DEFAULT 0,
			access_time DATETIME DEFAULT CURRENT_TIMESTAMP,
			timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
			user_name TEXT,
			FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,
			FOREIGN KEY (resource_id) REFERENCES resources (id) ON DELETE CASCADE
		);

		CREATE TABLE IF NOT EXISTS admin (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			username TEXT UNIQUE NOT NULL,
			password_hash TEXT NOT NULL,
			api_key TEXT UNIQUE NOT NULL,
			primary_color TEXT DEFAULT '#d25a2c',
			navigation_color TEXT DEFAULT '#2d2d2d',
			link_color TEXT DEFAULT '#ffffff',
			logo_color TEXT DEFAULT '#d25a2c',
			logo_font_color TEXT DEFAULT '#ffffff',
			access_log_retention_days INTEGER DEFAULT 90,
			maintenance_log_retention_days INTEGER DEFAULT 180,
			maintenance_threshold INTEGER DEFAULT 75,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP
		);

		CREATE TABLE IF NOT EXISTS admin_sessions (
			token_hash TEXT PRIMARY KEY,
			admin_id INTEGER NOT NULL REFERENCES admin(id) ON DELETE CASCADE,
			expires_at INTEGER NOT NULL
		);

		CREATE INDEX IF NOT EXISTS idx_access_logs_timestamp ON access_logs (timestamp);
		CREATE INDEX IF NOT EXISTS idx_access_logs_resource ON access_logs (resource_id);
		CREATE INDEX IF NOT EXISTS idx_access_logs_user ON access_logs (user_id);
		CREATE INDEX IF NOT EXISTS idx_users_rfid ON users (rfid);
		CREATE INDEX IF NOT EXISTS idx_resources_resource_id ON resources (resource_id);
		CREATE INDEX IF NOT EXISTS idx_resources_type ON resources (type);
		CREATE INDEX IF NOT EXISTS idx_maintenance_intervals_resource ON maintenance_intervals (resource_id);
		CREATE INDEX IF NOT EXISTS idx_maintenance_events_resource ON maintenance_events (resource_id);

		CREATE TABLE IF NOT EXISTS settings (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			key TEXT UNIQUE NOT NULL,
			value TEXT,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
		);
	`);

	// Add new columns to existing resources table if they don't exist
	try {
		db.prepare("ALTER TABLE resources ADD COLUMN enabled BOOLEAN DEFAULT TRUE").run();
	} catch (error) {
		// Column already exists, ignore the error
	}

	// Add new retention columns to existing admin table if they don't exist
	try {
		db.prepare("ALTER TABLE admin ADD COLUMN access_log_retention_days INTEGER DEFAULT 90").run();
	} catch (error) {
		// Column already exists, ignore the error
	}
	
	try {
		db.prepare("ALTER TABLE admin ADD COLUMN maintenance_log_retention_days INTEGER DEFAULT 180").run();
	} catch (error) {
		// Column already exists, ignore the error
	}
	
	try {
		db.prepare("ALTER TABLE resources ADD COLUMN connection_status TEXT DEFAULT 'offline'").run();
	} catch (error) {
		// Column already exists, ignore the error
	}

	// Add maintenance_threshold column to existing admin table if it doesn't exist
	try {
		db.prepare("ALTER TABLE admin ADD COLUMN maintenance_threshold INTEGER DEFAULT 75").run();
	} catch (error) {
		// Column already exists, ignore the error
	}
	
	// Add timezone column to existing admin table if it doesn't exist
	try {
		db.prepare("ALTER TABLE admin ADD COLUMN timezone TEXT DEFAULT 'America/New_York'").run();
	} catch (error) {
		// Column already exists, ignore the error
	}
	
	try {
		db.prepare("ALTER TABLE resources ADD COLUMN category TEXT").run();
	} catch (error) {
		// Column already exists, ignore the error
	}
	
	// Rename card_present_required to require_card_present for consistency
	try {
		db.prepare("ALTER TABLE resources RENAME COLUMN card_present_required TO require_card_present").run();
	} catch (error) {
		// Column might not exist or already renamed
	}
	
	// Pre-session installations must gain these fields before building the index.
	const logColumns = new Set(db.pragma('table_info(access_logs)').map(column => column.name));
	for (const [name, type] of Object.entries({
		session_start: 'DATETIME', session_end: 'DATETIME', usage_minutes: 'INTEGER DEFAULT 0',
		access_method: "TEXT NOT NULL DEFAULT 'rfid'", session_id: 'TEXT', user_name: 'TEXT', access_granted: 'BOOLEAN NOT NULL DEFAULT FALSE'
	})) {
		if (!logColumns.has(name)) db.exec(`ALTER TABLE access_logs ADD COLUMN ${name} ${type}`);
	}
	db.exec('CREATE INDEX IF NOT EXISTS idx_access_logs_session ON access_logs (session_start, session_end)');

	// Add color columns to existing admin table if they don't exist
	try {
		db.prepare("ALTER TABLE admin ADD COLUMN primary_color TEXT DEFAULT '#d25a2c'").run();
	} catch (error) {
		// Column already exists, ignore the error
	}
	
	try {
		db.prepare("ALTER TABLE admin ADD COLUMN navigation_color TEXT DEFAULT '#2d2d2d'").run();
	} catch (error) {
		// Column already exists, ignore the error
	}
	
	try {
		db.prepare("ALTER TABLE admin ADD COLUMN link_color TEXT DEFAULT '#ffffff'").run();
	} catch (error) {
		// Column already exists, ignore the error
	}
	
	try {
		db.prepare("ALTER TABLE admin ADD COLUMN logo_color TEXT DEFAULT '#d25a2c'").run();
	} catch (error) {
		// Column already exists, ignore the error
	}
	
	try {
		db.prepare("ALTER TABLE admin ADD COLUMN logo_font_color TEXT DEFAULT '#ffffff'").run();
	} catch (error) {
		// Column already exists, ignore the error
	}

	// Add new user fields for Stripe integration and enhanced user management
	try {
		db.prepare("ALTER TABLE users ADD COLUMN enabled BOOLEAN DEFAULT TRUE").run();
	} catch (error) {
		// Column already exists, ignore the error
	}
	
	try {
		db.prepare("ALTER TABLE users ADD COLUMN address TEXT").run();
	} catch (error) {
		// Column already exists, ignore the error
	}
	
	try {
		db.prepare("ALTER TABLE users ADD COLUMN customer_id TEXT").run();
	} catch (error) {
		// Column already exists, ignore the error
	}
	
	try {
		db.prepare("ALTER TABLE users ADD COLUMN subscription_type TEXT").run();
	} catch (error) {
		// Column already exists, ignore the error
	}
	
	try {
		db.prepare("ALTER TABLE users ADD COLUMN subscription_expires DATETIME").run();
	} catch (error) {
		// Column already exists, ignore the error
	}
	
	try {
		db.prepare("ALTER TABLE users ADD COLUMN updated_at DATETIME").run();
		// Set initial values for updated_at to match created_at
		db.prepare("UPDATE users SET updated_at = created_at WHERE updated_at IS NULL").run();
	} catch (error) {
		// Column already exists, ignore the error
	}

	// Older installations store only the plan name and expiration date.
	const columns = new Set(db.pragma('table_info(users)').map(column => column.name));
	for (const [name, type] of Object.entries({
		subscription_id: 'TEXT', subscription_status: 'TEXT', cancel_at_period_end: 'INTEGER DEFAULT 0',
		archived_at: 'DATETIME'
	})) {
		if (!columns.has(name)) db.exec(`ALTER TABLE users ADD COLUMN ${name} ${type}`);
	}
	db.exec(`
		CREATE INDEX IF NOT EXISTS idx_users_customer ON users(customer_id);
		CREATE INDEX IF NOT EXISTS idx_users_card ON users(rfid COLLATE NOCASE);
		CREATE TABLE IF NOT EXISTS member_activity (
			id INTEGER PRIMARY KEY,
			user_id INTEGER NOT NULL REFERENCES users(id),
			action TEXT NOT NULL,
			details TEXT NOT NULL,
			request_id TEXT UNIQUE,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP
		);
		CREATE INDEX IF NOT EXISTS idx_member_activity ON member_activity(user_id, id);
	`);

	// Initialize default Stripe settings if they don't exist
	try {
		const stripeEnabledExists = db.prepare('SELECT COUNT(*) as count FROM settings WHERE key = ?').get('stripe_enabled');
		if (stripeEnabledExists.count === 0) {
			db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('stripe_enabled', 'false');
			db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('stripe_webhook_secret', '');
			db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('stripe_public_key', '');
			db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('stripe_secret_key', '');
		}
	} catch (error) {
		// Settings table may not exist yet, ignore
	}

	initializeCommunity(db);
	initializeOperations(db);
	if (!db.pragma('table_info(resources)').some(c => c.name === 'qr_access')) {
		db.exec('ALTER TABLE resources ADD COLUMN qr_access INTEGER NOT NULL DEFAULT 0 CHECK (qr_access=0 OR (manual_usage=0 AND require_card_present=0))');
	}
	db.exec(`
		CREATE TABLE IF NOT EXISTS qr_controllers (
			resource_id INTEGER PRIMARY KEY REFERENCES resources(id) ON DELETE CASCADE,
			digest TEXT NOT NULL
		);
		CREATE TRIGGER IF NOT EXISTS unpair_qr AFTER UPDATE OF qr_access,type ON resources
			WHEN NEW.qr_access != OLD.qr_access OR NEW.type != OLD.type
			BEGIN DELETE FROM qr_controllers WHERE resource_id=OLD.id; END;
	`);
}

export function unassignedCard() {
	// Preserve the existing NOT NULL / UNIQUE constraint without issuing a usable card.
	return 'TEMP' + crypto.randomUUID();
}

export function generateResourceId() {
	const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
	let result = '';
	for (let i = 0; i < 6; i++) {
		result += chars.charAt(Math.floor(Math.random() * chars.length));
	}
	return result;
}

export function generateApiKey() {
	return crypto.randomBytes(32).toString('hex');
}

const scrypt = promisify(crypto.scrypt);
const pbkdf2 = promisify(crypto.pbkdf2);

export async function hashPassword(password) {
	const salt = crypto.randomBytes(16).toString('hex');
	const key = await scrypt(password, salt, 64);
	return `scrypt$${salt}$${key.toString('hex')}`;
}

export async function verifyPassword(password, hash) {
	const legacy = !hash.startsWith('scrypt$');
	const [, salt, key] = hash.split('$');
	const actual = legacy
		? await pbkdf2(password, 'makerpass-salt', 10000, 64, 'sha512')
		: await scrypt(password, salt, 64);
	const expected = Buffer.from(legacy ? hash : key, 'hex');
	return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

export const sessionLifetime = 7 * 24 * 60 * 60;

function tokenHash(token) {
	return crypto.createHash('sha256').update(token).digest('hex');
}

export const sessionDb = {
	create(adminId) {
		const db = getDb();
		const token = crypto.randomBytes(32).toString('hex');
		db.prepare('DELETE FROM admin_sessions WHERE expires_at <= unixepoch()').run();
		db.prepare('INSERT INTO admin_sessions VALUES (?, ?, unixepoch() + ?)')
			.run(tokenHash(token), adminId, sessionLifetime);
		return token;
	},

	isValid(token) {
		return !!token && !!getDb().prepare(
			'SELECT 1 FROM admin_sessions WHERE token_hash = ? AND expires_at > unixepoch()'
		).get(tokenHash(token));
	},

	revoke(token) {
		if (token) getDb().prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash(token));
	}
};

// Database operations for users
export const userDb = {
	getAll() {
		const db = getDb();
		return db.prepare('SELECT * FROM users ORDER BY name').all();
	},

	getById(id) {
		const db = getDb();
		return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
	},

	getByRfid(rfid) {
		const db = getDb();
		const matches = db.prepare('SELECT * FROM users WHERE rfid = ? COLLATE NOCASE LIMIT 2').all(rfid);
		return matches.length === 1 ? matches[0] : null;
	},

	create(user) {
		const db = getDb();
		const stmt = db.prepare('INSERT INTO users (name, rfid, email) VALUES (?, ?, ?)');
		return stmt.run(user.name, user.rfid, user.email);
	},

	update(id, user) {
		const db = getDb();
		const stmt = db.prepare('UPDATE users SET name = ?, rfid = ?, email = ? WHERE id = ?');
		return stmt.run(user.name, user.rfid, user.email, id);
	},

	delete(id) {
		const db = getDb();
		const stmt = db.prepare('DELETE FROM users WHERE id = ?');
		return stmt.run(id);
	}
};

// Database operations for resources
export const resourceDb = {
	getAll() {
		const db = getDb();
		return db.prepare('SELECT * FROM resources ORDER BY type, category, name').all();
	},

	getAllByType(type) {
		const db = getDb();
		return db.prepare('SELECT * FROM resources WHERE type = ? ORDER BY category, name').all(type);
	},

	getById(id) {
		const db = getDb();
		return db.prepare('SELECT * FROM resources WHERE id = ?').get(id);
	},

	getByResourceId(resourceId) {
		const db = getDb();
		return db.prepare('SELECT * FROM resources WHERE resource_id = ?').get(resourceId);
	},

	create(resource) {
		const db = getDb();
		const resourceId = generateResourceId();
		const stmt = db.prepare(`
			INSERT INTO resources (resource_id, name, type, enabled, connection_status, require_card_present, category, manual_usage, qr_access)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		`);
		return { 
			...stmt.run(
				resourceId, 
				resource.name, 
				resource.type,
				resource.enabled !== false ? 1 : 0,
				resource.connection_status || 'offline',
				resource.require_card_present && !resource.manual_usage && !resource.qr_access ? 1 : 0,
				resource.category || null,
				resource.type === 'machine' && resource.manual_usage ? 1 : 0,
				resource.qr_access ? 1 : 0
			), 
			resourceId 
		};
	},

	update(id, resource) {
		const db = getDb();
		const stmt = db.prepare(`
			UPDATE resources SET 
				name = ?, 
				type = ?, 
				enabled = ?, 
				require_card_present = ?, 
				category = ?, manual_usage = ?, qr_access = ?
			WHERE id = ?
		`);
		return stmt.run(
			resource.name, 
			resource.type,
			resource.enabled ? 1 : 0,
			resource.require_card_present && !resource.manual_usage && !resource.qr_access ? 1 : 0,
			resource.category || null,
			resource.type === 'machine' && resource.manual_usage ? 1 : 0,
			resource.qr_access ? 1 : 0,
			id
		);
	},

	updateStatus(id, enabled) {
		const db = getDb();
		const stmt = db.prepare('UPDATE resources SET enabled = ? WHERE id = ?');
		return stmt.run(enabled ? 1 : 0, id);
	},

	updateConnectionStatus(resourceId, status) {
		const db = getDb();
		const stmt = db.prepare('UPDATE resources SET connection_status = ? WHERE resource_id = ?');
		return stmt.run(status, resourceId);
	},

	delete(id) {
		const db = getDb();
		const stmt = db.prepare('DELETE FROM resources WHERE id = ?');
		return stmt.run(id);
	},

	getByCategory() {
		const db = getDb();
		const resources = db.prepare('SELECT * FROM resources ORDER BY type, category, name').all();
		
		const grouped = {
			doors: [],
			machines: {}
		};
		
		resources.forEach(resource => {
			if (resource.type === 'door') {
				grouped.doors.push(resource);
			} else if (resource.type === 'machine') {
				const category = resource.category || 'uncategorized';
				if (!grouped.machines[category]) {
					grouped.machines[category] = [];
				}
				grouped.machines[category].push(resource);
			}
		});
		
		return grouped;
	},

	getMaintenanceIntervals(resourceId) {
		const db = getDb();
		return db.prepare('SELECT * FROM maintenance_intervals WHERE resource_id = ? ORDER BY created_at').all(resourceId);
	},

	getMaintenanceEvents(resourceId, limit = 10) {
		const db = getDb();
		return db.prepare(`
			SELECT me.*, u.name as performed_by_name
			FROM maintenance_events me
			LEFT JOIN users u ON me.performed_by = u.id
			WHERE me.resource_id = ? 
			ORDER BY me.maintenance_date DESC 
			LIMIT ?
		`).all(resourceId, limit);
	},

	searchUsers(search = '') {
		const db = getDb();
		if (!search.trim()) {
			return db.prepare(`
				SELECT id, name, email 
				FROM users WHERE archived_at IS NULL
				ORDER BY name 
				LIMIT 10
			`).all();
		}
		
		const searchTerm = `%${search.trim()}%`;
		return db.prepare(`
			SELECT id, name, email 
			FROM users 
			WHERE archived_at IS NULL AND (name LIKE ? OR email LIKE ?)
			ORDER BY name 
			LIMIT 10
		`).all(searchTerm, searchTerm);
	}
};

// Database operations for maintenance intervals
export const maintenanceDb = {
	getIntervalsByResource(resourceId) {
		const db = getDb();
		return db.prepare('SELECT * FROM maintenance_intervals WHERE resource_id = ? ORDER BY created_at').all(resourceId);
	},

	createInterval(interval) {
		const db = getDb();
		const stmt = db.prepare(`
			INSERT INTO maintenance_intervals (
				resource_id, name, description, interval_type, interval_value, 
				warning_threshold, display_unit, enabled
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		`);
		return stmt.run(
			interval.resource_id,
			interval.name || 'Maintenance',
			interval.description || '',
			interval.interval_type,
			interval.interval_value,
			interval.warning_threshold || 0,
			interval.display_unit || 'hours',
			interval.enabled !== false ? 1 : 0
		);
	},

	updateInterval(id, interval) {
		const db = getDb();
		const stmt = db.prepare(`
			UPDATE maintenance_intervals SET 
				name = ?, 
				description = ?,
				interval_type = ?, 
				interval_value = ?, 
				warning_threshold = ?,
				display_unit = ?, 
				enabled = ? 
			WHERE id = ?
		`);
		return stmt.run(
			interval.name || 'Maintenance',
			interval.description || '',
			interval.interval_type,
			interval.interval_value,
			interval.warning_threshold || 0,
			interval.display_unit || 'hours',
			interval.enabled !== false ? 1 : 0,
			id
		);
	},

	deleteInterval(id) {
		const db = getDb();
		const stmt = db.prepare('DELETE FROM maintenance_intervals WHERE id = ?');
		return stmt.run(id);
	},

	getMaintenanceEvents(resourceId) {
		const db = getDb();
		return db.prepare(`
			SELECT me.*, u.name as performed_by_name, mi.interval_type, mi.interval_value
			FROM maintenance_events me
			LEFT JOIN users u ON me.performed_by = u.id
			LEFT JOIN maintenance_intervals mi ON me.interval_id = mi.id
			WHERE me.resource_id = ?
			ORDER BY me.maintenance_date DESC
		`).all(resourceId);
	},

	createMaintenanceEvent(event) {
		const db = getDb();
		const now = new Date().toISOString();
		const stmt = db.prepare(`
			INSERT INTO maintenance_events (
				resource_id, 
				interval_id, 
				interval_name, 
				maintenance_type, 
				maintenance_date,
				notes, 
				performed_by
			) VALUES (?, ?, ?, ?, ?, ?, ?)
		`);
		return stmt.run(
			event.resource_id,
			event.interval_id || null,
			event.interval_name || null,
			event.maintenance_type || 'scheduled',
			now,
			event.notes || '',
			event.performed_by || null
		);
	},

	// Legacy method name for compatibility
	logMaintenanceEvent(resourceId, event) {
		return this.createMaintenanceEvent({
			resource_id: resourceId,
			...event
		});
	},

	getMaintenanceStatus(resourceId) {
		const db = getDb();
		
		// Get all enabled intervals for this resource
		const intervals = db.prepare(`
			SELECT * FROM maintenance_intervals 
			WHERE resource_id = ? AND enabled = 1
		`).all(resourceId);
		
		const status = [];
		const defaultWarning = adminDb.getMaintenanceThreshold();

		for (const interval of intervals) {
			let progress = 0;
			let remainingMinutes = null;
			let isOverdue = false;
			let nextDue = null;
			
			if (interval.interval_type === 'usage') {
				const last = db.prepare(`
					SELECT MAX(maintenance_date) AS serviced FROM maintenance_events
					WHERE resource_id = ? AND interval_id = ?
				`).get(resourceId, interval.id);
				const usage = logDb.getTotalUsage(resourceId, last.serviced).total_minutes;
				progress = (usage / interval.interval_value) * 100;
				isOverdue = usage >= interval.interval_value;
				remainingMinutes = Math.max(0, interval.interval_value - usage);
			} else if (interval.interval_type === 'time') {
				// Calculate time-based maintenance
				const lastMaintenance = db.prepare(`
					SELECT MAX(maintenance_date) as last_maintenance 
					FROM maintenance_events 
					WHERE resource_id = ? AND interval_id = ?
				`).get(resourceId, interval.id);
				
				// Use interval creation date as reference if no maintenance has been performed
				const referenceDate = lastMaintenance.last_maintenance || interval.created_at;
				
				// Use UTC for consistent timezone handling
				const now = new Date();
				const reference = new Date(referenceDate + (referenceDate.includes('Z') ? '' : 'Z')); // Ensure UTC parsing
				const minutesSinceReference = Math.floor((now - reference) / (1000 * 60));
				
				progress = (minutesSinceReference / interval.interval_value) * 100;
				isOverdue = minutesSinceReference >= interval.interval_value;
				
				// Calculate next due date
				const nextDueDate = new Date(reference.getTime() + (interval.interval_value * 60 * 1000));
				nextDue = nextDueDate.toISOString();
			}
			
			const threshold = interval.warning_threshold
				? 100 * (interval.interval_value - interval.warning_threshold) / interval.interval_value
				: defaultWarning;
			status.push({
				remainingMinutes,
				isWarning: !isOverdue && progress >= threshold,
				interval_id: interval.id,
				type: interval.interval_type,
				value: interval.interval_value,
				display_unit: interval.display_unit,
				progress: Math.min(progress, 100),
				isOverdue,
				nextDue
			});
		}
		
		return status;
	},

	getAllMaintenanceAlerts() {
		const db = getDb();
		
		// Get all resources that have maintenance intervals
		const resources = db.prepare(`
			SELECT DISTINCT r.id, r.name, r.type, r.category
			FROM resources r
			JOIN maintenance_intervals mi ON r.id = mi.resource_id
			WHERE mi.enabled = 1 AND r.type = 'machine'
		`).all();
		
		const alerts = [];
		
		for (const resource of resources) {
			const maintenanceStatus = this.getMaintenanceStatus(resource.id);
			
			// Get intervals with their details for context
			const intervals = db.prepare(`
				SELECT * FROM maintenance_intervals 
				WHERE resource_id = ? AND enabled = 1
			`).all(resource.id);
			
			for (const status of maintenanceStatus) {
				const interval = intervals.find(i => i.id === status.interval_id);
				if (!interval) continue;
				
				if (status.isOverdue || status.isWarning) {
					alerts.push({
						resourceId: resource.id,
						resourceName: resource.name,
						resourceType: resource.type,
						resourceCategory: resource.category,
						intervalId: interval.id,
						intervalName: interval.name,
						description: interval.description,
						progress: status.progress,
						isOverdue: status.isOverdue,
						isWarning: status.isWarning,
						nextDue: status.nextDue,
						displayUnit: interval.display_unit,
						intervalType: interval.interval_type
					});
				}
			}
		}
		
		// Sort by severity: overdue first, then warnings, then by progress descending
		alerts.sort((a, b) => {
			if (a.isOverdue && !b.isOverdue) return -1;
			if (!a.isOverdue && b.isOverdue) return 1;
			if (a.isWarning && !b.isWarning) return -1;
			if (!a.isWarning && b.isWarning) return 1;
			return b.progress - a.progress;
		});
		
		return alerts;
	},

	getAllMaintenanceLogs(filters = {}) {
		const db = getDb();
		const { limit = 50, resourceId, userId, maintenanceType, startDate, endDate } = filters;
		
		let query = `
			SELECT 
				me.*,
				r.name as resource_name,
				r.resource_id as resource_code,
				r.category as resource_category,
				u.name as performed_by_name,
				mi.name as interval_name
			FROM maintenance_events me
			LEFT JOIN resources r ON me.resource_id = r.id
			LEFT JOIN users u ON me.performed_by = u.id
			LEFT JOIN maintenance_intervals mi ON me.interval_id = mi.id
			WHERE 1=1
		`;
		
		const params = [];
		
		if (resourceId) {
			query += ' AND me.resource_id = ?';
			params.push(resourceId);
		}
		
		if (userId) {
			query += ' AND me.performed_by = ?';
			params.push(userId);
		}
		
		if (maintenanceType) {
			query += ' AND me.maintenance_type = ?';
			params.push(maintenanceType);
		}
		
		if (startDate) {
			query += ' AND me.maintenance_date >= ?';
			params.push(startDate);
		}
		
		if (endDate) {
			query += ' AND me.maintenance_date <= ?';
			params.push(endDate);
		}
		
		query += ' ORDER BY me.maintenance_date DESC LIMIT ?';
		params.push(limit);
		
		return db.prepare(query).all(...params);
	}
};

// Database operations for user-resource permissions
export const permissionDb = {
	hasQrAccess(userId) {
		return !!getDb().prepare(`SELECT 1 FROM user_resources p JOIN resources r ON r.id=p.resource_id
			WHERE p.user_id=? AND r.qr_access=1`).get(userId);
	},

	getUserPermissions(userId) {
		const db = getDb();
		return db.prepare(`
			SELECT r.* FROM resources r
			JOIN user_resources ur ON r.id = ur.resource_id
			WHERE ur.user_id = ?
		`).all(userId);
	},

	getResourceUsers(resourceId) {
		const db = getDb();
		return db.prepare(`
			SELECT u.* FROM users u
			JOIN user_resources ur ON u.id = ur.user_id
			WHERE ur.resource_id = ?
		`).all(resourceId);
	},

	grant(userId, resourceId) {
		const db = getDb();
		const stmt = db.prepare('INSERT OR IGNORE INTO user_resources (user_id, resource_id) VALUES (?, ?)');
		return stmt.run(userId, resourceId);
	},

	revoke(userId, resourceId) {
		const db = getDb();
		const stmt = db.prepare('DELETE FROM user_resources WHERE user_id = ? AND resource_id = ?');
		return stmt.run(userId, resourceId);
	},

	hasAccess(userId, resourceId) {
		const db = getDb();
		const result = db.prepare('SELECT COUNT(*) as count FROM user_resources WHERE user_id = ? AND resource_id = ?').get(userId, resourceId);
		return result.count > 0;
	}
};

// Database operations for access logs
export const logDb = {
	getAll(filters = {}) {
		return readLogs(getDb(), filters);
	},

	counts(filters = {}) {
		return countAttempts(getDb(), filters);
	},

	stats(resourceId, now = DateTime.now()) {
		const zone = adminDb.getTimezone();
		const today = now.setZone(zone);
		const until = today.toISODate();
		const range = start => this.counts({ resourceId, ...calendarRange(start.toISODate(), until, zone) });
		const daily = range(today);
		if (!resourceId) return daily;
		return {
			...this.counts({ resourceId }), today: daily.granted,
			week: range(today.minus({ days: 6 })).granted,
			month: range(today.startOf('month')).granted
		};
	},

	create(log) {
		const db = getDb();
		const stmt = db.prepare(`
			INSERT INTO access_logs (
				user_id, resource_id, rfid, success, access_granted, reason, 
				session_id, session_start, session_end, usage_minutes, user_name, access_method
			) 
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`);
		return stmt.run(
			log.user_id || null,
			log.resource_id,
			log.rfid,
			log.success ? 1 : 0,
			log.success && !(log.session_end && !log.session_start) ? 1 : 0,
			log.reason || '',
			log.session_id || null,
			log.session_start || null,
			log.session_end || null,
			log.usage_minutes || 0,
			log.user_name || null, log.access_method || 'rfid'
		);
	},

	startSession(userId, resourceId, rfid, method = 'rfid') {
		return this.create({
			user_id: userId, resource_id: resourceId, rfid, access_method: method, success: true,
			reason: 'Session started', session_start: new Date().toISOString()
		});
	},

	endSession(logId, resourceId, endingUserId = null) {
		const db = getDb();
		return db.transaction(() => {
			const end = new Date().toISOString();
			const session = db.prepare(`
				UPDATE access_logs SET session_end = @end,
					usage_minutes = MAX(0, CAST((unixepoch(@end, 'subsec') - unixepoch(session_start, 'subsec')) / 60 AS INTEGER))
				WHERE id = @logId AND resource_id = @resourceId
					AND session_start IS NOT NULL AND session_end IS NULL
					AND (@endingUserId IS NULL OR user_id = @endingUserId)
				RETURNING user_id, resource_id, rfid, access_method
			`).get({ end, logId, resourceId, endingUserId });
			if (!session) return false;

			// The original session owns the usage. This row is only an audit event.
			this.create({
				...session, success: true, session_end: end, session_id: String(logId),
				reason: endingUserId ? 'Session completed' : 'Session ended'
			});
			return true;
		})();
	},

	getActiveSession(resourceId) {
		return this.getAll({ resourceId, active: true, limit: 1 })[0];
	},

	getAllActiveSessions() {
		return this.getAll({ active: true, limit: -1 });
	},

	getTotalUsage(resourceId, since = null) {
		// Count session rows only. Older databases also recorded the duration
		// on a separate end event. Clip sessions spanning a maintenance reset.
		return getDb().prepare(`
			SELECT CAST(COALESCE(SUM(MAX(0,
				ROUND(unixepoch(COALESCE(session_end, 'now'), 'subsec') * 1000) -
				ROUND(MAX(unixepoch(session_start, 'subsec'), COALESCE(unixepoch(@since, 'subsec'), 0)) * 1000)
			 )), 0) / 60000 AS INTEGER) +
				(SELECT COALESCE(SUM(minutes),0) FROM machine_jobs
				 WHERE resource_id=@id AND voided_at IS NULL
				 AND (@since IS NULL OR julianday(submitted_at) > julianday(@since))) AS total_minutes
			FROM access_logs WHERE resource_id = @id AND session_start IS NOT NULL
		`).get({ since, id: resourceId });
	},

	getRecentAccess(resourceId) {
		return this.getAll({ resourceId, success: 1, attemptsOnly: true, limit: 1 })[0];
	}
};

// Admin operations
export const adminDb = {
	needsSetup() {
		const db = getDb();
		const adminExists = db.prepare('SELECT COUNT(*) as count FROM admin').get();
		return adminExists.count === 0;
	},

	async createInitialAdmin(username, password) {
		const db = getDb();
		const apiKey = generateApiKey();
		const passwordHash = await hashPassword(password);
		
		const stmt = db.prepare(`
			INSERT INTO admin (username, password_hash, api_key) 
			SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM admin)
		`);
		return stmt.run(username, passwordHash, apiKey);
	},

	verifyApiKey(apiKey) {
		const db = getDb();
		return db.prepare('SELECT * FROM admin WHERE api_key = ?').get(apiKey);
	},

	async verifyLogin(username, password) {
		const db = getDb();
		const admin = db.prepare('SELECT * FROM admin WHERE username = ?').get(username);
		if (admin && await verifyPassword(password, admin.password_hash)) {
			if (!admin.password_hash.startsWith('scrypt$')) {
				db.prepare('UPDATE admin SET password_hash = ? WHERE id = ? AND password_hash = ?')
					.run(await hashPassword(password), admin.id, admin.password_hash);
			}
			return admin;
		}
		return null;
	},

	async updatePassword(id, newPassword) {
		const db = getDb();
		const passwordHash = await hashPassword(newPassword);
		const stmt = db.prepare('UPDATE admin SET password_hash = ? WHERE id = ?');
		return db.transaction(() => {
			db.prepare('DELETE FROM admin_sessions WHERE admin_id = ?').run(id);
			return stmt.run(passwordHash, id);
		})();
	},

	regenerateApiKey(id) {
		const db = getDb();
		const newApiKey = generateApiKey();
		const stmt = db.prepare('UPDATE admin SET api_key = ? WHERE id = ?');
		stmt.run(newApiKey, id);
		return newApiKey;
	},

	getAdmin() {
		const db = getDb();
		return db.prepare('SELECT * FROM admin LIMIT 1').get();
	},

	updateThemeColors(id, colors) {
		const db = getDb();
		const stmt = db.prepare(`
			UPDATE admin SET 
				primary_color = ?, 
				navigation_color = ?, 
				link_color = ?, 
				logo_color = ?,
				logo_font_color = ? 
			WHERE id = ?
		`);
		return stmt.run(
			colors.primary_color,
			colors.navigation_color,
			colors.link_color,
			colors.logo_color,
			colors.logo_font_color,
			id
		);
	},

	// Data retention settings
	updateRetentionSettings(id, accessLogDays, maintenanceLogDays) {
		const db = getDb();
		const stmt = db.prepare(`
			UPDATE admin SET 
				access_log_retention_days = ?, 
				maintenance_log_retention_days = ? 
			WHERE id = ?
		`);
		return stmt.run(accessLogDays, maintenanceLogDays, id);
	},

	getRetentionSettings() {
		const db = getDb();
		const admin = db.prepare('SELECT access_log_retention_days, maintenance_log_retention_days FROM admin LIMIT 1').get();
		return {
			accessLogRetentionDays: admin?.access_log_retention_days || 90,
			maintenanceLogRetentionDays: admin?.maintenance_log_retention_days || 180
		};
	},

	// Maintenance threshold settings
	getMaintenanceThreshold() {
		const db = getDb();
		const admin = db.prepare('SELECT maintenance_threshold FROM admin LIMIT 1').get();
		return admin?.maintenance_threshold || 75;
	},

	updateMaintenanceThreshold(id, threshold) {
		const db = getDb();
		const stmt = db.prepare(`
			UPDATE admin SET maintenance_threshold = ? WHERE id = ?
		`);
		return stmt.run(threshold, id);
	},

	// Timezone settings
	getTimezone() {
		const db = getDb();
		const admin = db.prepare('SELECT timezone FROM admin LIMIT 1').get();
		return admin?.timezone || 'America/New_York';
	},

	updateTimezone(id, timezone) {
		const db = getDb();
		const stmt = db.prepare(`
			UPDATE admin SET timezone = ? WHERE id = ?
		`);
		return stmt.run(timezone, id);
	},

	// Cleanup functions
	cleanupOldAccessLogs(retentionDays = null) {
		const db = getDb();
		
		// Get retention setting if not provided
		if (retentionDays === null) {
			const settings = this.getRetentionSettings();
			retentionDays = settings.accessLogRetentionDays;
		}
		
		const cutoffDate = new Date();
		cutoffDate.setDate(cutoffDate.getDate() - retentionDays);
		
		const stmt = db.prepare(`
			DELETE FROM access_logs 
			WHERE timestamp < datetime(?) AND (session_start IS NULL OR session_end IS NOT NULL)
		`);
		
		const result = stmt.run(cutoffDate.toISOString());
		console.log(`Cleaned up ${result.changes} access logs older than ${retentionDays} days`);
		return result.changes;
	},

	cleanupOldMaintenanceEvents(retentionDays = null) {
		const db = getDb();
		
		// Get retention setting if not provided
		if (retentionDays === null) {
			const settings = this.getRetentionSettings();
			retentionDays = settings.maintenanceLogRetentionDays;
		}
		
		const cutoffDate = new Date();
		cutoffDate.setDate(cutoffDate.getDate() - retentionDays);
		
		const stmt = db.prepare(`
			DELETE FROM maintenance_events 
			WHERE maintenance_date < ?
		`);
		
		const result = stmt.run(cutoffDate.toISOString());
		console.log(`Cleaned up ${result.changes} maintenance events older than ${retentionDays} days`);
		return result.changes;
	},

	cleanupAllOldData() {
		const accessDeleted = this.cleanupOldAccessLogs();
		const maintenanceDeleted = this.cleanupOldMaintenanceEvents();
		
		return {
			accessLogsDeleted: accessDeleted,
			maintenanceEventsDeleted: maintenanceDeleted,
			totalDeleted: accessDeleted + maintenanceDeleted
		};
	},

	// Get data usage statistics
	getDataStatistics() {
		const db = getDb();
		
		const stats = {
			accessLogs: {
				total: db.prepare('SELECT COUNT(*) as count FROM access_logs').get().count,
				last30Days: db.prepare(`
					SELECT COUNT(*) as count FROM access_logs 
					WHERE timestamp > datetime('now', '-30 days')
				`).get().count,
				last90Days: db.prepare(`
					SELECT COUNT(*) as count FROM access_logs 
					WHERE timestamp > datetime('now', '-90 days')
				`).get().count,
				oldest: db.prepare(`
					SELECT timestamp FROM access_logs 
					ORDER BY timestamp ASC LIMIT 1
				`).get()?.timestamp
			},
			maintenanceEvents: {
				total: db.prepare('SELECT COUNT(*) as count FROM maintenance_events').get().count,
				last30Days: db.prepare(`
					SELECT COUNT(*) as count FROM maintenance_events 
					WHERE maintenance_date > datetime('now', '-30 days')
				`).get().count,
				last180Days: db.prepare(`
					SELECT COUNT(*) as count FROM maintenance_events 
					WHERE maintenance_date > datetime('now', '-180 days')
				`).get().count,
				oldest: db.prepare(`
					SELECT maintenance_date FROM maintenance_events 
					ORDER BY maintenance_date ASC LIMIT 1
				`).get()?.maintenance_date
			},
			totalRecords: 0,
			databaseSize: this.getDatabaseSize()
		};
		
		stats.totalRecords = stats.accessLogs.total + stats.maintenanceEvents.total;
		
		return stats;
	},

	getDatabaseSize() {
		const db = getDb();
		try {
			const sizeResult = db.prepare('SELECT page_count * page_size as size FROM pragma_page_count(), pragma_page_size()').get();
			return sizeResult?.size || 0;
		} catch (error) {
			console.error('Error getting database size:', error);
			return 0;
		}
	}
};

// Database operations for settings
export const settingsDb = {
	get(key) {
		const db = getDb();
		const result = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
		return result?.value || null;
	},

	set(key, value) {
		const db = getDb();
		db.prepare(`
			INSERT INTO settings (key, value, updated_at) 
			VALUES (?, ?, CURRENT_TIMESTAMP)
			ON CONFLICT(key) DO UPDATE SET 
				value = excluded.value,
				updated_at = CURRENT_TIMESTAMP
		`).run(key, value);
	},

	getAll() {
		const db = getDb();
		const results = db.prepare('SELECT key, value FROM settings').all();
		return results.reduce((acc, { key, value }) => {
			acc[key] = value;
			return acc;
		}, {});
	},

	delete(key) {
		const db = getDb();
		db.prepare('DELETE FROM settings WHERE key = ?').run(key);
	}
};
