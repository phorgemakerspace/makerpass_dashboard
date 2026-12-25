import { randomUUID } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { getDb, sessionDb } from '../database.js';
import { chunkSize, uploads } from '../course-content.js';
import { portalSession } from './portal.js';
import { pruneLearningFiles, readFileRange, storedFileExists, writePart } from './learning-storage.js';
import { EventProblem } from './events.js';

const mimeTypes = {
	jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
	mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
	pdf: 'application/pdf', txt: 'text/plain',
	docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
	xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};

// Ignore browser-provided MIME types. Documents are always served as downloads.
function matchesFormat(ext, bytes) {
	const header = bytes.subarray(0, 64).toString('latin1');
	const hex = bytes.subarray(0, 16).toString('hex');
	switch (ext) {
		case 'jpg': case 'jpeg': return hex.startsWith('ffd8ff');
		case 'png': return hex.startsWith('89504e470d0a1a0a0000000d49484452');
		case 'gif': return /^GIF8[79]a/.test(header);
		case 'webp': return /^RIFF....WEBPVP8/s.test(header);
		case 'webm': return hex.startsWith('1a45dfa3') && header.includes('webm');
		case 'mov': return /^....(ftypqt  |moov|mdat|wide)/s.test(header);
		case 'mp4': return /^....ftyp(iso.|mp4.|avc1|M4V |MSNV|dash)/s.test(header);
		case 'pdf': return /^%PDF-\d\.\d/.test(header);
		case 'txt': return !bytes.includes(0);
		case 'docx': case 'pptx': case 'xlsx':
			return hex.startsWith('504b0304') && bytes.includes('[Content_Types].xml');
		default: return false;
	}
}

export async function uploadPart(actor, course, form) {
	const kind = form.get('kind'), name = form.get('name');
	const size = Number(form.get('size')), offset = Number(form.get('offset'));
	const part = form.get('part');
	if (!Object.hasOwn(uploads, kind) || typeof name !== 'string' || !name.trim() ||
		name.length > 200 || /[\x00-\x1f\x7f/\\]/.test(name)) throw new EventProblem('Check the file name and type.');
	const spec = uploads[kind];
	const ext = name.split('.').pop().toLowerCase();
	if (!name.includes('.') || !spec.extensions.includes(ext)) throw new EventProblem('Choose a supported ' + kind + ' file.');
	if (!Number.isSafeInteger(size) || size < 1 || size > spec.mib * 1024 * 1024)
		throw new EventProblem('Choose a nonempty file up to ' + spec.mib + ' MiB.');
	if (!Number.isSafeInteger(offset) || offset < 0 || offset >= size || offset % chunkSize ||
		!(part instanceof Blob) || part.size !== Math.min(chunkSize, size - offset))
		throw new EventProblem('Incomplete file. Retry the upload.');
	const bytes = Buffer.from(await part.arrayBuffer());
	if ((!offset || ext === 'txt') && !matchesFormat(ext, bytes)) throw new EventProblem('File contents do not match the selected format.');

	const db = getDb();
	const c = db.prepare('SELECT status,author FROM courses WHERE course=?').get(course);
	if (!c || c.status === 'archived' || !(actor.admin || (actor.creator && c.author === actor.id && c.status === 'draft')))
		throw new EventProblem('This course is unavailable for uploads.');
	// Commit cleanup independently so a failed upload cannot restore expired links.
	if (!offset) db.transaction(pruneLearningFiles).immediate(db);
	return db.transaction(() => {
		const id = offset ? form.get('file') : randomUUID();
		if (!offset) {
			// A pending link lets the editor preview an upload before the next save.
			const reserved = db.prepare(`SELECT coalesce(sum(size),0) total FROM learning_files f JOIN course_files l
				ON l.file=f.id WHERE l.course=? AND l.live=0`).get(course).total;
			if (reserved + size > 2 * 1024 ** 3) throw new EventProblem('Draft uploads exceed 2 GiB for this course.');
			db.prepare('INSERT INTO learning_files(id,kind,name,mime,size) VALUES(?,?,?,?,?)').run(id,kind,name,mimeTypes[ext],size);
			db.prepare('INSERT INTO course_files(course,file) VALUES(?,?)').run(course,id);
		}
		const updated = db.prepare(`UPDATE learning_files SET received=received+? WHERE id=? AND received=? AND size=?
			AND kind=? AND name=? AND EXISTS(SELECT 1 FROM course_files WHERE file=? AND course=?)`)
			.run(bytes.length,id,offset,size,kind,name,id,course);
		if (!updated.changes) throw new EventProblem('The upload changed. Choose the file again.');
		try {
			writePart(db,id,offset,bytes,size);
		} catch (err) {
			console.error('Learning file write failed', err.code);
			throw new EventProblem('Cannot store this upload. Check available disk space and upload directory permissions.');
		}
		if (offset) db.prepare('UPDATE course_files SET touched=CURRENT_TIMESTAMP WHERE course=? AND file=?').run(course,id);
		return { file: id, received: offset + bytes.length, name };
	}).immediate();
}

// Never trust a file name, type or course association supplied in lesson JSON.
export function attachedFile(course, file, kind) {
	const record = typeof file === 'string' && getDb().prepare(`SELECT f.id,f.name,f.size FROM learning_files f
		JOIN course_files l ON f.id=l.file WHERE l.course=? AND f.id=? AND f.kind=? AND f.received=f.size`)
		.get(course, file, kind);
	if (!record || !storedFileExists(getDb(),record)) throw new EventProblem('Choose a completed upload from this course.');
	return record.name;
}

export function syncFiles(key, files, publishing) {
	const db = getDb();
	db.prepare(`UPDATE course_files SET draft=0,live=CASE WHEN ? THEN 0 ELSE live END,touched=CURRENT_TIMESTAMP
		WHERE course=? AND (draft=1 OR (? AND live=1))`).run(+publishing,key,+publishing);
	const link = db.prepare(`UPDATE course_files SET draft=?,live=CASE WHEN ? THEN 1 ELSE live END WHERE course=? AND file=?`);
	for (const file of files) link.run(+!publishing,+publishing,key,file);
}

function byteRange(value, size) {
	const match = /^bytes=(\d*)-(\d*)$/i.exec(value);
	if (!match || (!match[1] && !match[2])) return;
	const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
	const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
	if (start <= end) return { start, end };
}

export function serveFile({ cookies, params, request }) {
	const db = getDb();
	const member = portalSession(cookies)?.member;
	const admin = sessionDb.isValid(cookies.get('session'));
	const row = db.prepare(`SELECT f.* FROM learning_files f JOIN course_files l ON l.file=f.id
		JOIN courses c ON c.course=l.course WHERE f.id=? AND f.received=f.size AND
		(? OR (? AND c.status='published' AND l.live=1) OR
			(c.author=? AND c.status='draft' AND EXISTS(SELECT 1 FROM learning_roles r JOIN users u ON u.id=r.member_id
				WHERE r.member_id=c.author AND r.creator=1 AND u.enabled=1 AND u.archived_at IS NULL)))`)
		.get(params.file,+admin,+!!member,member?.id ?? null);
	if (!row) error(404, 'File unavailable.');
	const range = request.headers.get('range');
	const part = range && byteRange(range, row.size);
	if (range && !part) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + row.size } });
	const { start, end } = part || { start: 0, end: row.size - 1 };
	const disposition = row.kind === 'document' ? 'attachment' : 'inline';
	const headers = {
		'Content-Type': row.mime, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes',
		'Content-Disposition': disposition + "; filename*=UTF-8''" + encodeURIComponent(row.name).replace(/'/g, '%27'),
		'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
		'Content-Security-Policy': "default-src 'none'; sandbox"
	};
	if (part) headers['Content-Range'] = `bytes ${start}-${end}/${row.size}`;
	let stream;
	try {
		stream = readFileRange(db,row,start,end,request.method === 'HEAD');
	} catch {
		error(404, 'File unavailable.');
	}
	return new Response(stream, { status: part ? 206 : 200, headers });
}
