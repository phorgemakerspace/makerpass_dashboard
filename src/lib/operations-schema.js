import { initializeLearning } from './learning-schema.js';

export function initializeOperations(db) {
	if (!db.pragma('table_info(resources)').some(c => c.name === 'manual_usage')) {
		db.exec('ALTER TABLE resources ADD COLUMN manual_usage INTEGER NOT NULL DEFAULT 0');
	}
	// SQLite cannot change a CHECK in place. Keep the original report IDs,
	// deduplication keys and void history across the one-time table rebuild.
	db.transaction(() => {
		const table = db.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name='machine_jobs'").get();
		const capped = /minutes\s+BETWEEN\s+1\s+AND\s+1440\b/i.test(table?.sql);
		if (capped) db.exec('ALTER TABLE machine_jobs RENAME TO machine_jobs_capped');
		db.exec(`CREATE TABLE IF NOT EXISTS machine_jobs (
			id INTEGER PRIMARY KEY, resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
			member_id INTEGER NOT NULL REFERENCES users(id), minutes INTEGER NOT NULL CHECK(typeof(minutes)='integer' AND minutes > 0),
			note TEXT NOT NULL, submitted_at TEXT NOT NULL, request_id TEXT UNIQUE NOT NULL, voided_at TEXT
		)`);
		if (capped) db.exec(`
			INSERT INTO machine_jobs (id,resource_id,member_id,minutes,note,submitted_at,request_id,voided_at)
			SELECT id,resource_id,member_id,minutes,note,submitted_at,request_id,voided_at FROM machine_jobs_capped;
			DROP TABLE machine_jobs_capped;
		`);
		db.exec('CREATE INDEX IF NOT EXISTS machine_jobs_resource ON machine_jobs(resource_id,submitted_at)');
	}).immediate();
	db.exec(`
		CREATE TABLE IF NOT EXISTS waivers (
			id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
			revision INTEGER NOT NULL, required INTEGER NOT NULL DEFAULT 0,
			published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, retired_at TEXT
		);
		CREATE TABLE IF NOT EXISTS waiver_records (
			id INTEGER PRIMARY KEY, waiver_id INTEGER NOT NULL REFERENCES waivers(id),
			member_id INTEGER NOT NULL REFERENCES users(id), method TEXT NOT NULL,
			signer TEXT NOT NULL, signed_on TEXT NOT NULL, reference TEXT, statement TEXT, account_email TEXT,
			content BLOB, file_type TEXT, recorded_at TEXT DEFAULT CURRENT_TIMESTAMP, voided_at TEXT
		);
		CREATE UNIQUE INDEX IF NOT EXISTS current_record ON waiver_records(member_id,waiver_id) WHERE voided_at IS NULL;
		CREATE VIEW IF NOT EXISTS pending_waivers AS
			SELECT u.id member_id, w.id waiver_id, w.required
			FROM users u CROSS JOIN waivers w WHERE w.retired_at IS NULL AND NOT EXISTS (
				SELECT 1 FROM waiver_records r WHERE r.member_id=u.id AND r.waiver_id=w.id AND r.voided_at IS NULL
			);
		CREATE TABLE IF NOT EXISTS welcome_template (
			id INTEGER PRIMARY KEY CHECK(id=1), subject TEXT NOT NULL, body TEXT NOT NULL, automatic INTEGER DEFAULT 0
		);
		INSERT OR IGNORE INTO welcome_template(id,subject,body)
			VALUES(1,'Welcome to MakerPass, {{name}}!',
			'Hi {{name}},

Welcome to the makerspace! Use your setup link below to choose a password. In My account, complete your safety training and sign your required waivers before your first visit.

{{account}}

See upcoming events and classes at {{events}}.

See you in the shop!');
		CREATE TABLE IF NOT EXISTS member_credentials (
			member_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
			password_hash TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
		);
		CREATE TABLE IF NOT EXISTS account_invites (
			member_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
			digest TEXT NOT NULL UNIQUE, email TEXT NOT NULL COLLATE NOCASE, expires INTEGER NOT NULL
		);
		CREATE TRIGGER IF NOT EXISTS expire_account_setup AFTER UPDATE OF email, archived_at ON users
			WHEN OLD.email != NEW.email COLLATE NOCASE OR OLD.archived_at IS NOT NEW.archived_at
			BEGIN
				DELETE FROM account_invites WHERE member_id=OLD.id;
				DELETE FROM member_credentials WHERE member_id=OLD.id AND OLD.email != NEW.email COLLATE NOCASE;
			END;
		CREATE TABLE IF NOT EXISTS welcomes (
			member_id INTEGER PRIMARY KEY REFERENCES users(id), email TEXT NOT NULL, subject TEXT NOT NULL,
			body TEXT NOT NULL, status TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
		);
		CREATE TABLE IF NOT EXISTS training_completions (
			member_id INTEGER NOT NULL REFERENCES users(id), course TEXT NOT NULL, title TEXT NOT NULL,
			completed_at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(member_id,course)
		);
		CREATE TABLE IF NOT EXISTS machine_requirements (
			id INTEGER PRIMARY KEY AUTOINCREMENT, resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
			course TEXT NOT NULL, title TEXT NOT NULL, UNIQUE(resource_id,course)
		);
		CREATE TABLE IF NOT EXISTS training_signoffs (
			id INTEGER PRIMARY KEY AUTOINCREMENT, requirement_id INTEGER NOT NULL REFERENCES machine_requirements(id) ON DELETE CASCADE,
			member_id INTEGER NOT NULL REFERENCES users(id), note TEXT NOT NULL, signed_at TEXT DEFAULT CURRENT_TIMESTAMP,
			UNIQUE(requirement_id,member_id)
		);
	`);
	db.transaction(() => {
		if (!db.pragma('table_info(resources)').some(c => c.name === 'static_access')) {
			db.exec(`ALTER TABLE resources ADD COLUMN static_access INTEGER NOT NULL DEFAULT 0 CHECK(static_access IN (0,1));
				DROP VIEW IF EXISTS machine_training;`);
		}
		initializeLearning(db);
	}).immediate();
	db.exec(`
		CREATE TABLE IF NOT EXISTS onboarding_policy (
			id INTEGER PRIMARY KEY CHECK(id=1), door_id INTEGER REFERENCES resources(id),
			course TEXT REFERENCES courses(course), approval INTEGER NOT NULL DEFAULT 0
		);
		INSERT OR IGNORE INTO onboarding_policy(id) VALUES(1);
		CREATE TABLE IF NOT EXISTS member_onboarding (
			member_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
			door_id INTEGER REFERENCES resources(id) ON DELETE SET NULL, course TEXT REFERENCES courses(course),
			approval_pending INTEGER NOT NULL DEFAULT 0, activated_at TEXT
		);
		CREATE VIEW IF NOT EXISTS onboarding_status AS
			SELECT m.*, r.name door, r.enabled door_enabled, c.title, c.status='published' available,
				EXISTS(SELECT 1 FROM user_resources p WHERE p.user_id=m.member_id AND p.resource_id=m.door_id) assigned,
				EXISTS(SELECT 1 FROM member_credentials p WHERE p.member_id=m.member_id) has_password,
				EXISTS(SELECT 1 FROM waivers WHERE retired_at IS NULL AND required=1) has_waiver_policy,
				EXISTS(SELECT 1 FROM certification_status s WHERE s.member_id=m.member_id
					AND s.course=m.course AND s.validity='Valid') trained
			FROM member_onboarding m LEFT JOIN resources r ON r.id=m.door_id
			LEFT JOIN courses c ON c.course=m.course;
	`);
}
