import { randomUUID } from 'node:crypto';
import { blankModule, limits, mediaTypes, textTypes, publishingIssues, validResource } from '../course-content.js';
import { getDb } from '../database.js';
import { EventProblem } from './events.js';
import { attachedFile, syncFiles } from './learning-files.js';
import { logActivity } from './members.js';

export function check(ok, message = 'You do not have permission for this action.') {
	if (!ok) throw new EventProblem(message);
}

export function roles(id) {
	const row = getDb().prepare(`SELECT creator,instructor FROM learning_roles JOIN users ON users.id=member_id
		WHERE member_id=? AND enabled=1 AND archived_at IS NULL`).get(id);
	return { creator: !!row?.creator, instructor: !!row?.instructor };
}

export function assignRoles(actor, form) {
	check(actor.admin);
	const id = Number(form.get('member'));
	const creator = Number(form.has('creator')), instructor = Number(form.has('instructor'));
	const db = getDb();
	check(db.prepare('SELECT 1 FROM users WHERE id=? AND archived_at IS NULL').get(id), 'Select a current member.');
	db.prepare(`INSERT INTO learning_roles VALUES(?,?,?) ON CONFLICT(member_id)
		DO UPDATE SET creator=excluded.creator,instructor=excluded.instructor`).run(id,creator,instructor);
	logActivity(id, 'Learning roles changed', ['Member', creator && 'Content creator', instructor && 'Instructor'].filter(Boolean).join(' · '));
	return { message: 'Roles saved.' };
}

function string(value, limit, required = false) {
	check(typeof value === 'string' && value.trim().length <= limit && (!required || value.trim()),
		'Check required fields and text lengths.');
	return value.trim();
}

function resourceUrl(value) {
	const url = string(value, 1500);
	check(!url || validResource(url), 'Use an HTTPS address without credentials for every lesson resource.');
	return url;
}

function parseBlock(block, key, files) {
	const type = block?.type;
	check(typeof type === 'string', 'Choose a block type.');
	if (Object.hasOwn(textTypes, type)) {
		return { type, text: string(block.text, type === 'heading' ? 200 : 30000) };
	}
	check(Object.hasOwn(mediaTypes, type), 'Choose a supported block type.');
	const result = { type, url: resourceUrl(block.url), label: string(block.label, 300) };
	if (block.file !== undefined) {
		check(!result.url, 'Choose either a file or an HTTPS link.');
		result.filename = attachedFile(key, block.file, type);
		result.file = block.file;
		files.add(block.file);
	}
	if (type === 'image') result.alt = string(block.alt, 500);
	return result;
}

// Reconstruct a bounded document, including the answer key, before accepting any edits.
function parseContent(raw, publish, key, files) {
	check(typeof raw === 'string' && raw.length <= limits.characters, 'Keep the course under 500,000 characters.');
	let parsed;
	try { parsed = JSON.parse(raw); } catch { throw new EventProblem('Invalid course content.'); }
	check(Array.isArray(parsed?.modules) && parsed.modules.length <= limits.modules &&
		Array.isArray(parsed.quiz) && parsed.quiz.length <= limits.questions, 'Use up to 30 modules and 100 questions.');
	let count = 0;
	const modules = parsed.modules.map(m => {
		check(Array.isArray(m?.lessons), 'Check the lessons in each module.');
		const title = string(m.title, 140);
		const lessons = m.lessons.map(l => {
			check(++count <= limits.lessons && l, 'Use up to 150 lessons.');
			const title = string(l.title, 140);
			if (l.blocks !== undefined) {
				check(Array.isArray(l.blocks) && l.blocks.length <= limits.blocks, 'Use up to 60 blocks per lesson.');
				return { title, blocks: l.blocks.map(block => parseBlock(block, key, files)) };
			}
			// Accept forms from the original single-resource builder.
			check(typeof l.media === 'string' && Object.hasOwn(mediaTypes, l.media), 'Check the media type.');
			return { title, body: string(l.body, 30000), url: resourceUrl(l.url), media: l.media };
		});
		return { title, lessons };
	});
	const quiz = parsed.quiz.map(q => {
		check(Array.isArray(q?.choices) && q.choices.length >= 2 && q.choices.length <= 6 &&
			(q.correct === null || (Number.isInteger(q.correct) && q.correct >= 0 && q.correct < q.choices.length)),
			'Use 2–6 choices and one correct answer for each question.');
		return { prompt: string(q.prompt, 1000), choices: q.choices.map(c => string(c, 500)), correct: q.correct };
	});
	if (publish) {
		const [issue] = publishingIssues({ modules, quiz });
		if (issue) throw new EventProblem(issue.where + ' · ' + issue.message);
	}
	const content = JSON.stringify({ modules, quiz });
	check(content.length <= limits.characters, 'Keep the course under 500,000 characters.');
	return content;
}

export function createCourse(actor, source = null) {
	check(actor.admin || actor.creator);
	const db = getDb();
	const original = source && db.prepare('SELECT * FROM courses WHERE course=?').get(source);
	if (source) check(original && (actor.admin || (original.author === actor.id && original.status === 'draft')));
	const key = 'course-' + randomUUID().slice(0, 12);
	const content = JSON.stringify({ modules: [blankModule()], quiz:[] });
	db.prepare(`INSERT INTO courses(course,title,summary,author,content,passing,practical,valid_days) VALUES(?,?,?,?,?,?,?,?)`)
		.run(key, original ? ('Copy of ' + original.title).slice(0,140) : 'Untitled course',original?.summary || '',
			actor.id,original?.content || content,original?.passing ?? 80,original?.practical ?? 0,original?.valid_days ?? 0);
	if (original) {
		// Copies share immutable file data, never the original course's edit permissions.
		db.prepare(`INSERT INTO course_files(course,file,draft)
			SELECT ?,file,1 FROM course_files WHERE course=? AND (CASE WHEN ? THEN draft ELSE live END)=1`)
			.run(key, source, +(original.status === 'draft'));
	}
	return key;
}

export function editorCourse(actor, key) {
	const db = getDb();
	const course = db.prepare('SELECT * FROM courses WHERE course=?').get(key);
	check(course && (actor.admin || (actor.creator && course.author === actor.id && course.status === 'draft')), 'This course is unavailable for editing.');
	// Learner queries only read courses, never the working copy or its answer key.
	const edit = db.prepare('SELECT draft FROM course_edits WHERE course=?').get(key);
	if (edit) Object.assign(course, JSON.parse(edit.draft));
	return { ...course, hasEdits: !!edit, content: JSON.parse(course.content) };
}

function applyUpdate(db, key, content, practical, recertify, actor) {
	// Invalidate stale lesson/quiz submissions and pending review forms even for
	// routine edits. Preserve the learner's position where it still exists.
	const { modules, quiz } = JSON.parse(content);
	const total = modules.reduce((sum,m) => sum + m.lessons.length, 0);
	if (!recertify) {
		// A learner at a removed quiz (or review) must have a way to finish.
		db.prepare(`UPDATE course_progress SET revision=revision+1,
			done=CASE WHEN state='certified' THEN min(done,?)
				WHEN state!='studying' AND ? THEN ? ELSE min(done,?) END,
			state=CASE WHEN state IN ('pending','returned') AND NOT ? THEN 'studying' ELSE state END
			WHERE course=?`).run(total, practical, total, quiz.length ? total : total-1, practical, key);
		return;
	}
	const affected = db.prepare(`SELECT member_id FROM certification_status WHERE course=? AND validity='Valid'
		UNION SELECT member_id FROM training_signoffs s JOIN machine_requirements r ON r.id=s.requirement_id
			WHERE r.course=? AND (s.expires_at IS NULL OR s.expires_at>CURRENT_TIMESTAMP)
		UNION SELECT member_id FROM course_progress WHERE course=? AND state!='certified'`).all(key,key,key);
	for (const { member_id } of affected) logActivity(member_id,'Recertification required',[key,actor.label].join(' · '));
	db.prepare(`UPDATE training_completions SET expires_at=CURRENT_TIMESTAMP WHERE course=?
		AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP)`).run(key);
	db.prepare(`UPDATE training_signoffs SET expires_at=CURRENT_TIMESTAMP
		WHERE requirement_id IN (SELECT id FROM machine_requirements WHERE course=?)
		AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP)`).run(key);
	// Keep the prior certificate and serial until a new one is issued. Its
	// expired status enables the existing Start retraining workflow.
	db.prepare(`UPDATE course_progress SET revision=revision+1, updated_at=CURRENT_TIMESTAMP,
		state=CASE WHEN state='certified' THEN 'certified' ELSE 'studying' END,
		done=0,attempts=0,score=NULL,feedback=NULL WHERE course=?`).run(key);
}

export function saveCourse(actor, key, form) {
	const db = getDb();
	return db.transaction(() => writeCourse(db,actor,key,form)).immediate();
}

function writeCourse(db, actor, key, form) {
	const course = editorCourse(actor,key);
	const op = form.get('operation');
	const live = course.status === 'published';
	check(course.revision === Number(form.get('revision')), 'This course changed. Reload before saving.');
	if (op === 'discard') {
		check(actor.admin && live && course.hasEdits, 'No saved changes to discard.');
		db.prepare('DELETE FROM course_edits WHERE course=?').run(key);
		db.prepare('UPDATE courses SET revision=revision+1 WHERE course=?').run(key);
		syncFiles(key,new Set(),false);
		return { message: 'Unpublished changes discarded.' };
	}
	if (op === 'archive' || op === 'restore') {
		check(actor.admin);
		check((op === 'archive' && course.status === 'published') || (op === 'restore' && course.status === 'archived'),
			'Course status has changed.');
		if (op === 'archive') {
			check(!course.hasEdits, 'Publish or discard changes before archiving.');
			check(!db.prepare('SELECT 1 FROM onboarding_policy WHERE course=? UNION ALL SELECT 1 FROM member_onboarding WHERE course=? AND door_id IS NOT NULL').get(key,key),
				'This course is required for front door access.');
			check(!db.prepare('SELECT 1 FROM machine_requirements WHERE course=?').get(key),
				'Replace this requirement on linked machines before archiving.');
			check(!db.prepare("SELECT 1 FROM course_progress p JOIN users u ON u.id=p.member_id WHERE u.archived_at IS NULL AND course=? AND state='pending'").get(key),
				'Finish pending practical reviews before archiving.');
		}
		db.prepare('UPDATE courses SET status=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE course=?')
			.run(op === 'archive' ? 'archived' : 'published',key);
		return { message: op === 'archive' ? 'Course archived.' : 'Course restored.' };
	}
	const publish = op === 'publish' || op === 'update';
	check(live ? actor.admin && (op === 'revise' || op === 'update') :
		course.status === 'draft' && (op === 'save' || (op === 'publish' && actor.admin)));
	const recertify = form.has('recertify');
	check(!recertify || live, 'Recertification applies only to a published course.');
	const title = string(form.get('title'),140,true);
	const summary = string(form.get('summary'),1200);
	const passing = Number(form.get('passing')), days = Number(form.get('days'));
	check(form.get('days') !== null && String(form.get('days')).trim() !== '', 'Enter the validity period in days.');
	check(Number.isInteger(passing) && passing >= 1 && passing <= 100 && Number.isInteger(days) && days >= 0 && days <= 3650,
		'Enter a pass mark of 1–100 and a validity period of 0–3650 days.');
	const files = new Set();
	const content = parseContent(form.get('content'),publish,key,files);
	const practical = Number(form.has('practical'));
	syncFiles(key, files, publish);
	const revision = course.revision + 1;
	if (live && !publish) {
		const draft = JSON.stringify({ title, summary, passing, practical, valid_days: days, content, recertify });
		db.prepare(`INSERT INTO course_edits VALUES(?,?) ON CONFLICT(course) DO UPDATE SET draft=excluded.draft`).run(key,draft);
		db.prepare('UPDATE courses SET revision=?,updated_at=CURRENT_TIMESTAMP WHERE course=?').run(revision,key);
		return { revision, message: 'Changes saved privately.' };
	}
	db.prepare(`UPDATE courses SET title=?,summary=?,content=?,passing=?,practical=?,valid_days=?,status=?,
		revision=?,updated_at=CURRENT_TIMESTAMP WHERE course=?`)
		.run(title,summary,content,passing,practical,days,publish ? 'published' : 'draft',revision,key);
	if (live) {
		applyUpdate(db,key,content,practical,recertify,actor);
		db.prepare('UPDATE machine_requirements SET title=? WHERE course=?').run(title,key);
		db.prepare('DELETE FROM course_edits WHERE course=?').run(key);
		return { revision, message: recertify ? 'Changes published. Recertification is required.' : 'Changes published. Existing certifications are unchanged.' };
	}
	return { revision, message: publish ? 'Course published. Members can start learning.' : 'Draft saved.' };
}

export function studio(actor) {
	check(actor.admin || actor.creator || actor.instructor);
	const db = getDb();
	const review = actor.admin || actor.instructor;
	const courses = db.prepare(`SELECT c.course,c.title,c.status,c.practical,c.passing,c.valid_days,c.author,
		EXISTS(SELECT 1 FROM course_edits e WHERE e.course=c.course) has_edits,
		u.name author_name,(SELECT count(*) FROM course_progress JOIN users x ON x.id=member_id WHERE x.archived_at IS NULL AND course=c.course) enrolled,
		(SELECT count(*) FROM certification_status JOIN users x ON x.id=member_id WHERE x.archived_at IS NULL AND course=c.course AND validity='Valid') certified,
		(SELECT count(*) FROM course_progress JOIN users x ON x.id=member_id WHERE x.archived_at IS NULL AND course=c.course AND state='pending') pending
		FROM courses c LEFT JOIN users u ON c.author=u.id
		WHERE ? OR c.status='published' OR (? AND c.author=?) ORDER BY c.updated_at DESC,c.title`)
		.all(+actor.admin,+actor.creator,actor.id);
	const people = review ? db.prepare(`SELECT u.id,u.name,u.enabled,${actor.admin ? 'u.email,r.creator,r.instructor' : 'NULL AS email'} FROM users u
		LEFT JOIN learning_roles r ON r.member_id=u.id WHERE u.archived_at IS NULL ORDER BY u.name`).all() : [];
	const progress = review ? db.prepare(`SELECT p.*,u.name,c.title,c.status,cs.validity,
		(SELECT sum(json_array_length(value,'$.lessons')) FROM json_each(c.content,'$.modules')) total
		FROM course_progress p JOIN users u ON u.id=p.member_id JOIN courses c USING(course)
		LEFT JOIN certification_status cs ON cs.course=p.course AND cs.member_id=p.member_id
		WHERE u.archived_at IS NULL ORDER BY p.updated_at DESC`).all() : [];
	const certificates = review ? db.prepare(`SELECT c.*,u.name FROM certification_status c JOIN users u ON u.id=c.member_id
		WHERE u.archived_at IS NULL ORDER BY c.completed_at DESC`).all() : [];
	const machines = actor.admin ? db.prepare(`SELECT q.course,r.name,r.resource_id FROM machine_requirements q
		JOIN resources r ON r.id=q.resource_id ORDER BY r.name`).all() : [];
	return { actor, courses, people, progress, certificates, machines };
}
