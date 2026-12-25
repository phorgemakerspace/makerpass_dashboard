import {
	closeSync, constants, createReadStream, fstatSync, fsyncSync, lstatSync,
	mkdirSync, openSync, readSync, renameSync, unlinkSync, writeSync
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';

// Only server-generated IDs become filenames. Course JSON and download URLs
// keep the same key even when the private storage directory is moved.
function storagePath(db, id) {
	if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) throw new Error('Invalid learning file ID');
	const root = resolve(process.env.LMS_UPLOAD_DIR || join(dirname(db.name), 'learning-uploads'));
	return join(root, id + '.lmsfile');
}

function syncDirectory(path) {
	if (process.platform === 'win32') return;
	const fd = openSync(dirname(path), 'r');
	try {
		fsyncSync(fd);
	} finally {
		closeSync(fd);
	}
}

function writeBytes(fd, bytes, offset) {
	let written = 0;
	while (written < bytes.length) {
		const n = writeSync(fd, bytes, written, bytes.length - written, offset + written);
		if (!n) throw new Error('Could not write learning file');
		written += n;
	}
}

// The caller holds the SQLite write transaction for this bounded chunk. The
// committed offset is authoritative, so a failed transaction can be retried.
export function writePart(db, id, offset, bytes, size) {
	const path = storagePath(db, id);
	if (!offset) mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	const fd = openSync(path, offset ? constants.O_WRONLY | constants.O_NOFOLLOW : 'wx', 0o600);
	try {
		const info = fstatSync(fd);
		if (!info.isFile() || info.size < offset || info.size > size) throw new Error('Unexpected learning file size');
		writeBytes(fd, bytes, offset);
		if (offset + bytes.length === size) fsyncSync(fd);
		if (!offset) syncDirectory(path);
	} catch (error) {
		if (!offset) unlinkSync(path);
		throw error;
	} finally {
		closeSync(fd);
	}
}

export function storedFileExists(db, { id, size }) {
	const file = lstatSync(storagePath(db, id), { throwIfNoEntry: false });
	return file?.isFile() && file.size === size;
}

export function readFileRange(db, { id, size }, start, end, head) {
	const path = storagePath(db, id);
	const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
	let stream;
	try {
		const info = fstatSync(fd);
		if (!info.isFile() || info.size !== size) throw new Error('Missing or incomplete learning file');
		if (head) return null;
		stream = createReadStream(path, { fd, start, end });
		return Readable.toWeb(stream, { strategy: { highWaterMark: 1 } });
	} finally {
		if (!stream) closeSync(fd);
	}
}

export function pruneLearningFiles(db) {
	db.exec("DELETE FROM course_files WHERE live=0 AND draft=0 AND touched < datetime('now','-1 day')");
	const unused = db.prepare('SELECT id FROM learning_files WHERE NOT EXISTS (SELECT 1 FROM course_files WHERE file=learning_files.id)').all();
	const remove = db.prepare('DELETE FROM learning_files WHERE id=?');
	for (const { id } of unused) {
		try {
			unlinkSync(storagePath(db, id));
		} catch (err) {
			if (err.code !== 'ENOENT') {
				console.warn('Could not remove unused learning file', id, err.code);
				continue;
			}
		}
		remove.run(id);
	}
}

// Run inside initializeLearning's transaction. Verify each legacy chunk before
// dropping the old table. A failed migration can safely resume on next startup.
export function migrateLearningFiles(db) {
	if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='learning_chunks'").get()) return;
	const chunks = db.prepare('SELECT offset,bytes FROM learning_chunks WHERE file=? ORDER BY offset');
	for (const { id, received, size } of db.prepare('SELECT id,received,size FROM learning_files').all()) {
		const path = storagePath(db, id);
		mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
		const temp = path + '.migrating';
		const existing = lstatSync(path, { throwIfNoEntry: false });
		if (existing && (!existing.isFile() || existing.size !== received)) throw new Error('Learning file conflict: ' + id);
		const fd = existing ? openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW) :
			openSync(temp, constants.O_CREAT | constants.O_TRUNC | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
		try {
			let offset = 0;
			for (const chunk of chunks.iterate(id)) {
				if (offset !== chunk.offset) throw new Error('Non-contiguous learning file: ' + id);
				if (existing) {
					const data = Buffer.alloc(chunk.bytes.length);
					if (readSync(fd, data, 0, data.length, offset) !== data.length || !data.equals(chunk.bytes))
						throw new Error('Learning file conflict: ' + id);
				} else writeBytes(fd, chunk.bytes, offset);
				offset += chunk.bytes.length;
			}
			if (offset !== received || received > size) throw new Error('Incomplete learning file: ' + id);
			if (!existing) fsyncSync(fd);
		} finally {
			closeSync(fd);
		}
		if (!existing) renameSync(temp, path);
		syncDirectory(path);
	}
	db.exec('DROP TABLE learning_chunks');
}
