// Event participation and email consent are independent of physical access.
export function initializeCommunity(db) {
	db.exec(`
		CREATE TABLE IF NOT EXISTS events (
			id INTEGER PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL,
			description TEXT NOT NULL, location TEXT NOT NULL, instructor TEXT NOT NULL,
			starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, capacity INTEGER NOT NULL CHECK(capacity > 0),
			price INTEGER NOT NULL DEFAULT 0 CHECK(price >= 0),
			status TEXT NOT NULL CHECK(status IN ('draft','published','closed','canceled')),
			created_at TEXT DEFAULT CURRENT_TIMESTAMP
		);
		CREATE INDEX IF NOT EXISTS event_schedule ON events(starts_at);
		CREATE TABLE IF NOT EXISTS tickets (
			id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES events(id),
			member_id INTEGER REFERENCES users(id), name TEXT NOT NULL, email TEXT COLLATE NOCASE NOT NULL,
			code TEXT UNIQUE NOT NULL, status TEXT NOT NULL CHECK(status IN ('reserved','issued','void','refunded')),
			price INTEGER NOT NULL, checkout_id TEXT UNIQUE, payment_id TEXT UNIQUE,
			created_at TEXT DEFAULT CURRENT_TIMESTAMP, checked_in_at TEXT, source TEXT
		);
		CREATE UNIQUE INDEX IF NOT EXISTS booked_seat ON tickets(event_id,email) WHERE status IN ('reserved','issued');
		CREATE INDEX IF NOT EXISTS ticket_holder ON tickets(email);
		CREATE TABLE IF NOT EXISTS ticket_refunds (
			payment_id TEXT PRIMARY KEY, attempt TEXT, completed INTEGER DEFAULT 0
		);
		CREATE VIEW IF NOT EXISTS ticket_state AS
			SELECT t.*, CASE WHEN r.completed=0 THEN 1 ELSE 0 END AS refunding
			FROM tickets t LEFT JOIN ticket_refunds r ON r.payment_id=t.payment_id;
		CREATE TABLE IF NOT EXISTS attendance_history (
			id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL REFERENCES tickets(id),
			action TEXT NOT NULL, source TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
		);
		CREATE TABLE IF NOT EXISTS portal_codes (
			email TEXT PRIMARY KEY COLLATE NOCASE, digest TEXT NOT NULL, expires INTEGER NOT NULL,
			attempts INTEGER NOT NULL DEFAULT 0, sent INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS portal_sessions (
			digest TEXT PRIMARY KEY, email TEXT NOT NULL COLLATE NOCASE, member_id INTEGER REFERENCES users(id),
			expires INTEGER NOT NULL
		);
		CREATE TRIGGER IF NOT EXISTS revoke_member_login AFTER UPDATE OF email, archived_at ON users
			WHEN OLD.email != NEW.email COLLATE NOCASE OR OLD.archived_at IS NOT NEW.archived_at
			BEGIN
				DELETE FROM portal_sessions WHERE member_id=OLD.id;
				DELETE FROM portal_codes WHERE email IN (OLD.email, NEW.email);
			END;
		CREATE TABLE IF NOT EXISTS mail_requests (origin TEXT, sent INTEGER);
		CREATE TABLE IF NOT EXISTS subscriptions (
			email TEXT PRIMARY KEY COLLATE NOCASE, token TEXT UNIQUE NOT NULL,
			enabled INTEGER NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
		);
		CREATE TABLE IF NOT EXISTS consent_history (
			id INTEGER PRIMARY KEY, email TEXT NOT NULL, enabled INTEGER NOT NULL,
			source TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
		);
		CREATE TABLE IF NOT EXISTS newsletters (
			id INTEGER PRIMARY KEY, subject TEXT NOT NULL, body TEXT NOT NULL,
			created_at TEXT DEFAULT CURRENT_TIMESTAMP, sent_at TEXT
		);
		CREATE TABLE IF NOT EXISTS deliveries (
			id INTEGER PRIMARY KEY, campaign_id INTEGER NOT NULL REFERENCES newsletters(id),
			email TEXT NOT NULL COLLATE NOCASE, status TEXT DEFAULT 'queued', UNIQUE(campaign_id,email)
		);
		CREATE INDEX IF NOT EXISTS mail_queue ON deliveries(status);
	`);
}
