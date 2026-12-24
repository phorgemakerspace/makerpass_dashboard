import { randomUUID } from 'node:crypto';
import { getDb } from '../database.js';
import { EventProblem } from './events.js';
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

// Reconstruct a bounded document, including the answer key, before accepting any edits.
function parseContent(raw, publish) {
	check(typeof raw === 'string' && raw.length <= 500000, 'Keep the course under 500,000 characters.');
	let parsed;
	try { parsed = JSON.parse(raw); } catch { throw new EventProblem('Invalid course content.'); }
	check(Array.isArray(parsed?.modules) && parsed.modules.length <= 30 && (!publish || parsed.modules.length)
		&& Array.isArray(parsed.quiz) && parsed.quiz.length <= 100, 'Add 1–30 modules and up to 100 questions.');
	let count = 0;
	const modules = parsed.modules.map(m => {
		check(Array.isArray(m?.lessons) && (!publish || m.lessons.length), 'Each module needs a lesson before publishing.');
		const title = string(m.title, 140, publish);
		const lessons = m.lessons.map(l => {
			check(++count <= 150 && ['link','video','image','document'].includes(l?.media), 'Check the media type and 150 lesson limit.');
			const url = string(l.url, 1500);
			if (url) {
				check(URL.canParse(url) && new URL(url).protocol === 'https:' && !new URL(url).username && !new URL(url).password,
					'Use an HTTPS address without credentials for every lesson resource.');
			}
			const body = string(l.body, 30000);
			check(!publish || body || url, 'Each lesson needs text or a resource.');
			return { title: string(l.title, 140, publish), body, url, media: l.media };
		});
		return { title, lessons };
	});
	const quiz = parsed.quiz.map(q => {
		check(Array.isArray(q?.choices) && q.choices.length >= 2 && q.choices.length <= 6 &&
			Number.isInteger(q.correct) && q.correct >= 0 && q.correct < q.choices.length,
			'Choose one correct answer for each question.');
		const choices = q.choices.map(c => string(c, 500, publish));
		check(!publish || new Set(choices).size === choices.length, 'Use distinct answers for each question.');
		return { prompt: string(q.prompt, 1000, publish), choices, correct: q.correct };
	});
	return JSON.stringify({ modules, quiz });
}

export function createCourse(actor, source = null) {
	check(actor.admin || actor.creator);
	const db = getDb();
	const original = source && db.prepare('SELECT * FROM courses WHERE course=?').get(source);
	if (source) check(original && (actor.admin || (original.author === actor.id && original.status === 'draft')));
	const key = 'course-' + randomUUID().slice(0, 12);
	const content = JSON.stringify({ modules: [{ title:'', lessons:[{ title:'', body:'', media:'link', url:'' }] }], quiz:[] });
	db.prepare(`INSERT INTO courses(course,title,summary,author,content,passing,practical,valid_days) VALUES(?,?,?,?,?,?,?,?)`)
		.run(key, original ? ('Copy of ' + original.title).slice(0,140) : 'Untitled course',original?.summary || '',
			actor.id,original?.content || content,original?.passing ?? 80,original?.practical ?? 0,original?.valid_days ?? 0);
	return key;
}

export function editorCourse(actor, key) {
	const course = getDb().prepare('SELECT * FROM courses WHERE course=?').get(key);
	check(course && (actor.admin || (actor.creator && course.author === actor.id && course.status === 'draft')), 'This course is unavailable for editing.');
	return { ...course, content: JSON.parse(course.content) };
}

export function saveCourse(actor, key, form) {
	const course = editorCourse(actor,key);
	const db = getDb();
	const op = form.get('operation');
	check(course.revision === Number(form.get('revision')), 'This course changed. Reload before saving.');
	if (op === 'archive' || op === 'restore') {
		check(actor.admin);
		check((op === 'archive' && course.status === 'published') || (op === 'restore' && course.status === 'archived'),
			'Course status has changed.');
		if (op === 'archive') {
			check(!db.prepare('SELECT 1 FROM machine_requirements WHERE course=?').get(key),
				'Replace this requirement on linked machines before archiving.');
			check(!db.prepare("SELECT 1 FROM course_progress p JOIN users u ON u.id=p.member_id WHERE u.archived_at IS NULL AND course=? AND state='pending'").get(key),
				'Finish pending practical reviews before archiving.');
		}
		db.prepare('UPDATE courses SET status=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE course=?')
			.run(op === 'archive' ? 'archived' : 'published',key);
		return { message: op === 'archive' ? 'Course archived.' : 'Course restored.' };
	}
	const publish = op === 'publish';
	check(course.status === 'draft' && (op === 'save' || (publish && actor.admin)));
	const title = string(form.get('title'),140,true);
	const summary = string(form.get('summary'),1200);
	const passing = Number(form.get('passing')), days = Number(form.get('days'));
	check(form.get('days') !== null && String(form.get('days')).trim() !== '', 'Enter the validity period in days.');
	check(Number.isInteger(passing) && passing >= 1 && passing <= 100 && Number.isInteger(days) && days >= 0 && days <= 3650,
		'Enter a pass mark of 1–100 and a validity period of 0–3650 days.');
	const content = parseContent(form.get('content'),publish);
	db.prepare(`UPDATE courses SET title=?,summary=?,content=?,passing=?,practical=?,valid_days=?,status=?,
		revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE course=?`)
		.run(title,summary,content,passing,Number(form.has('practical')),days,publish ? 'published' : 'draft',key);
	return { message: publish ? 'Course published. Members can start learning.' : 'Draft saved.' };
}

export function studio(actor) {
	check(actor.admin || actor.creator || actor.instructor);
	const db = getDb();
	const review = actor.admin || actor.instructor;
	const courses = db.prepare(`SELECT c.course,c.title,c.status,c.practical,c.passing,c.valid_days,c.author,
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
