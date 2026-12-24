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
	logDb.create({ resource_id: 1, rfid: '0101ABCD', success: false, reason: 'denied' });
	assert.deepEqual(logDb.getAll().map(r => r.outcome), ['Denied', 'Granted']);
	assert.equal(logDb.stats(1).total, 2);
});
