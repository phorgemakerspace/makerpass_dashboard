import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { initializeOperations } from '../src/lib/operations-schema.js';
import { writePart } from '../src/lib/server/learning-storage.js';

delete process.env.LMS_UPLOAD_DIR;

function legacy(t) {
	const dir = mkdtempSync(join(tmpdir(),'makerpass-migration-'));
	const db = new Database(join(dir,'practice.db'));
	t.after(() => {
		db.close();
		rmSync(dir,{ recursive:true });
	});
	db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT, archived_at TEXT);
		CREATE TABLE resources (id INTEGER PRIMARY KEY);
		CREATE TABLE learning_files (id TEXT PRIMARY KEY,kind TEXT,name TEXT,mime TEXT,size INTEGER,received INTEGER);
		CREATE TABLE learning_chunks (file TEXT,offset INTEGER,bytes BLOB,PRIMARY KEY(file,offset));`);
	const id = randomUUID();
	db.prepare("INSERT INTO learning_files VALUES(?,'document','notes.txt','text/plain',8,8)").run(id);
	const insert = db.prepare('INSERT INTO learning_chunks VALUES(?,?,?)');
	insert.run(id,4,Buffer.from('two!'));
	insert.run(id,0,Buffer.from('one!'));
	return {db,id, path:join(dir,'learning-uploads',id+'.lmsfile')};
}

test('upgrade exports ordered chunks beside the database and only keeps file metadata', t => {
	const {db,id,path} = legacy(t);
	initializeOperations(db);
	initializeOperations(db);
	assert.equal(readFileSync(path,'utf8'),'one!two!');
	assert.equal(db.prepare('SELECT id FROM learning_files').get().id,id);
	assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='learning_chunks'").get(),undefined);
});

test('a failed export keeps the original chunks and safely retries without overwriting conflicting bytes', t => {
	const {db,id,path} = legacy(t);
	const other = randomUUID();
	db.prepare("INSERT INTO learning_files VALUES(?,'video','demo.mp4','video/mp4',8,4)").run(other);
	assert.throws(() => initializeOperations(db),/Incomplete learning file/);
	assert.equal(db.prepare('SELECT count(*) n FROM learning_chunks').get().n,2);
	const file = db.prepare('SELECT id FROM learning_files WHERE id=?').get(id);
	assert.ok(file);
	db.prepare('INSERT INTO learning_chunks VALUES(?,0,?)').run(other,Buffer.from('part'));
	writeFileSync(path,'conflict');
	assert.throws(() => initializeOperations(db),/conflict/);
	assert.equal(readFileSync(path,'utf8'),'conflict');
	writeFileSync(path,'one!two!');
	initializeOperations(db);
	writePart(db,other,4,Buffer.from('done'),8);
	assert.equal(readFileSync(join(dirname(path),other+'.lmsfile'),'utf8'),'partdone');
});
