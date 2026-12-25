import { migrateLearningFiles } from './server/learning-storage.js';

// Keep existing member/course pairs. An old completion has no expiry unless staff revoke it.
export function initializeLearning(db) {
	const columns = db.pragma('table_info(training_completions)').map(c => c.name);
	if (!columns.includes('certificate')) {
		db.exec(`
			ALTER TABLE training_completions ADD COLUMN certificate TEXT;
			ALTER TABLE training_completions ADD COLUMN expires_at TEXT;
			ALTER TABLE training_completions ADD COLUMN revoked_at TEXT;
			ALTER TABLE training_completions ADD COLUMN issuer TEXT;
			ALTER TABLE training_signoffs ADD COLUMN expires_at TEXT;
			UPDATE training_completions SET certificate=lower(hex(randomblob(12)));
			DROP VIEW IF EXISTS machine_training;
		`);
	}
	db.exec(`
		CREATE TABLE IF NOT EXISTS learning_roles (
			member_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
			creator INTEGER NOT NULL, instructor INTEGER NOT NULL
		);
		CREATE TRIGGER IF NOT EXISTS clear_learning_roles AFTER UPDATE OF email, archived_at ON users
			WHEN OLD.email != NEW.email COLLATE NOCASE OR NEW.archived_at IS NOT NULL
			BEGIN DELETE FROM learning_roles WHERE member_id=OLD.id; END;

		CREATE TABLE IF NOT EXISTS courses (
			course TEXT PRIMARY KEY, title TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
			author INTEGER REFERENCES users(id), revision INTEGER NOT NULL DEFAULT 1,
			content TEXT NOT NULL, passing INTEGER NOT NULL DEFAULT 80, practical INTEGER NOT NULL DEFAULT 0,
			valid_days INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
		);
		CREATE TABLE IF NOT EXISTS course_edits (
			course TEXT PRIMARY KEY REFERENCES courses(course) ON DELETE CASCADE, draft TEXT NOT NULL
		);
		CREATE TABLE IF NOT EXISTS learning_files (
			id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL,
			size INTEGER NOT NULL, received INTEGER NOT NULL DEFAULT 0
		);
		CREATE TABLE IF NOT EXISTS course_files (
			course TEXT NOT NULL REFERENCES courses(course) ON DELETE CASCADE,
			file TEXT NOT NULL REFERENCES learning_files(id) ON DELETE CASCADE,
			live INTEGER NOT NULL DEFAULT 0, draft INTEGER NOT NULL DEFAULT 0,
			touched TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(course,file)
		);
		CREATE INDEX IF NOT EXISTS file_courses ON course_files(file);
		CREATE TABLE IF NOT EXISTS course_progress (
			member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, course TEXT NOT NULL REFERENCES courses(course),
			state TEXT NOT NULL CHECK(state IN ('studying','pending','returned','certified')),
			done INTEGER NOT NULL DEFAULT 0, score INTEGER, attempts INTEGER NOT NULL DEFAULT 0,
			feedback TEXT, revision INTEGER NOT NULL DEFAULT 1,
			updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(member_id,course)
		);
		CREATE INDEX IF NOT EXISTS course_roster ON course_progress(course,state);
		CREATE VIEW IF NOT EXISTS certification_status AS
			SELECT *, CASE WHEN revoked_at IS NOT NULL THEN 'Revoked'
				WHEN expires_at IS NOT NULL AND expires_at<=CURRENT_TIMESTAMP THEN 'Expired'
				ELSE 'Valid' END AS validity FROM training_completions;
		CREATE VIEW IF NOT EXISTS machine_training AS
			SELECT u.id member_id, r.id resource_id, r.resource_id machine_key, r.name machine,
				q.id requirement_id, q.course, q.title, c.completed_at, s.id signoff_id, s.signed_at, s.note,
				coalesce(c.expires_at,s.expires_at) expires_at,
				(c.member_id IS NOT NULL OR s.id IS NOT NULL) AS trained
			FROM machine_requirements q JOIN resources r ON r.id=q.resource_id
			JOIN users u ON (r.manual_usage=1 AND r.static_access=0) OR EXISTS (
				SELECT 1 FROM user_resources p WHERE p.user_id=u.id AND p.resource_id=r.id
			)
			LEFT JOIN certification_status c ON c.member_id=u.id AND c.course=q.course AND c.validity='Valid'
			LEFT JOIN training_signoffs s ON s.member_id=u.id AND s.requirement_id=q.id
				AND (s.expires_at IS NULL OR s.expires_at>CURRENT_TIMESTAMP)
			WHERE r.type='machine' AND u.archived_at IS NULL;
	`);
	if (!db.pragma('table_info(course_progress)').some(c => c.name === 'module_results')) {
		db.exec("ALTER TABLE course_progress ADD COLUMN module_results TEXT NOT NULL DEFAULT '{}'");
	}
	migrateLearningFiles(db);
	db.prepare(`INSERT OR IGNORE INTO courses(course,title,summary,status,content)
		VALUES('getting-started-v1','Using your MakerPass account',?,'published',?)`).run(
		'Get to know your account and learn to log machine time. This introduction is for demonstration only.',
		JSON.stringify({ modules: [{ title: 'Welcome', lessons: [{
			title: 'Your account and the workshop',
			body: 'Use My account to review waivers, manage email notifications and find your tickets.\n\nAt a machine with a job label, scan the QR code after use and enter your actual run time in minutes. This helps staff plan maintenance.',
			media: 'link', url: ''
		}] }], quiz: [] })
	);
	// Count imported completions as completed enrollments in the new catalog.
	db.exec(`INSERT OR IGNORE INTO course_progress(member_id,course,state,done,updated_at)
		SELECT t.member_id,t.course,'certified',
			(SELECT sum(json_array_length(value,'$.lessons')) FROM json_each(c.content,'$.modules')),
			coalesce(t.completed_at,CURRENT_TIMESTAMP)
		FROM training_completions t JOIN courses c USING(course)
		WHERE NOT EXISTS (SELECT 1 FROM course_progress p WHERE p.course=t.course AND p.member_id=t.member_id)`);
}
