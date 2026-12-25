import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

test('an existing log without session columns upgrades without changing historical decisions', async t => {
	const dir = mkdtempSync(join(tmpdir(), 'makerpass-upgrade-'));
	process.env.DB_PATH = join(dir, 'legacy.db');
	const old = new Database(process.env.DB_PATH);
	old.exec(`CREATE TABLE access_logs (
		id INTEGER PRIMARY KEY, user_id INTEGER, resource_id INTEGER, rfid TEXT,
		success INTEGER, reason TEXT, timestamp DATETIME DEFAULT CURRENT_TIMESTAMP);
		INSERT INTO access_logs(resource_id,rfid,success,reason) VALUES(1,'0101ABCD',1,'granted')`);
	old.close();
	const { getDb, resourceDb, logDb } = await import('../src/lib/database.js');
	t.after(() => {
		getDb().close();
		rmSync(dir, { recursive: true });
	});
	resourceDb.create({ name: 'Door', type: 'door' });
	logDb.create({ resource_id: 1, success: false, reason: 'denied' });
	assert.deepEqual(logDb.getAll().map(r => r.outcome), ['Denied', 'Granted']);
	assert.equal(logDb.stats(1).total, 2);
});

test('retiring reader credentials preserves member records, policies, history and controller pairings', async () => {
	const { migrateControllers } = await import('../src/lib/qr-migration.js');
	const db = new Database(':memory:');
	db.exec(`
		CREATE TABLE users(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, rfid TEXT UNIQUE NOT NULL, email TEXT UNIQUE);
		CREATE INDEX idx_users_card ON users(rfid COLLATE NOCASE);
		CREATE TABLE admin(id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE, api_key TEXT NOT NULL UNIQUE, password_hash TEXT);
		CREATE TABLE resources(id INTEGER PRIMARY KEY, name TEXT, require_card_present INTEGER, manual_usage INTEGER,
			qr_access INTEGER CHECK(qr_access=0 OR (manual_usage=0 AND require_card_present=0)));
		CREATE TABLE qr_controllers(resource_id INTEGER PRIMARY KEY REFERENCES resources(id),digest TEXT);
		CREATE TABLE access_logs(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id),rfid TEXT NOT NULL, success INTEGER);
		CREATE VIEW member_list AS SELECT id,name FROM users;
		CREATE TABLE permissions(user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, resource_id INTEGER REFERENCES resources(id));
		INSERT INTO users VALUES(8,'Alex','1234ABCD','alex@example.org');
		INSERT INTO admin VALUES(3,'local','old-key','hash');
		INSERT INTO resources VALUES(2,'Entrance',0,0,1);
		INSERT INTO qr_controllers VALUES(2,'digest');
		INSERT INTO permissions VALUES(8,2);
		INSERT INTO access_logs VALUES(1,8,'1234ABCD',1);
	`);
	migrateControllers(db);
	migrateControllers(db);
	assert.equal(db.prepare('SELECT name FROM member_list WHERE id=8').get().name,'Alex');
	assert.deepEqual(db.prepare('SELECT * FROM admin').get(),{id:3,username:'local',password_hash:'hash'});
	assert.equal(db.prepare('SELECT user_id FROM permissions').get().user_id,8);
	assert.equal(db.prepare('SELECT digest FROM qr_controllers').get().digest,'digest');
	assert.deepEqual(db.prepare('SELECT * FROM access_logs').get(),{id:1,user_id:8,success:1});
	assert.equal(db.prepare("INSERT INTO users(name,email) VALUES ('New','new@example.org')").run().lastInsertRowid,9);
	assert.deepEqual(db.pragma('foreign_key_check'),[]);
	assert.equal(db.pragma('foreign_keys',{simple:true}),1);
	db.close();
});
