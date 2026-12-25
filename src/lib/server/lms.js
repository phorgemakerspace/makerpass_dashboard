import { randomUUID } from 'node:crypto';
import { getDb } from '../database.js';
import { courseOutline } from '../course-outline.js';
import { gradeQuiz, quizFeedback } from '../quiz.js';
import { check, roles } from './courses.js';
import { logActivity } from './members.js';
import { memberTraining } from './training.js';

export function completions(id) {
	return getDb().prepare('SELECT * FROM certification_status WHERE member_id=? ORDER BY completed_at DESC').all(id);
}

export function catalog(id) {
	const courses = getDb().prepare(`SELECT c.course,c.title,c.summary,c.practical,c.valid_days,c.passing,
		json_array_length(c.content,'$.modules') modules,
		json_array_length(c.content,'$.quiz') questions,
		(SELECT count(*) FROM json_each(c.content,'$.modules') WHERE json_type(value,'$.quiz')='object') module_quizzes,
		(SELECT count(*) FROM json_each(p.module_results) WHERE json_extract(value,'$.complete')) passed_modules,
		(SELECT sum(json_array_length(value,'$.lessons')) FROM json_each(c.content,'$.modules')) total,
		p.state,p.done,p.score FROM courses c LEFT JOIN course_progress p ON p.course=c.course AND p.member_id=?
		WHERE c.status='published' ORDER BY c.title`).all(id);
	return { courses, training: completions(id), requirements: memberTraining(id), roles: roles(id) };
}

function published(key) {
	const row = getDb().prepare("SELECT * FROM courses WHERE course=? AND status='published'").get(key);
	return row && { ...row, content: JSON.parse(row.content) };
}

function progress(id, key) {
	const row = getDb().prepare('SELECT * FROM course_progress WHERE member_id=? AND course=?').get(id,key);
	if (row) row.module_results = JSON.parse(row.module_results);
	return row;
}

function certificate(id, key) {
	return getDb().prepare('SELECT * FROM certification_status WHERE member_id=? AND course=?').get(id,key);
}

export function learnerCourse(id, key) {
	const course = published(key);
	if (!course) return null;
	// An answer key is editor-only, including in SvelteKit's serialized page data.
	const redact = ({ type, prompt, choices, caseSensitive }) => {
		if (type === 'short') return { type, prompt, caseSensitive };
		if (type === 'numeric') return { type, prompt };
		return type ? { type, prompt, choices } : { prompt, choices };
	};
	course.content.quiz = course.content.quiz.map(redact);
	for (const m of course.content.modules) {
		if (m.quiz) m.quiz.questions = m.quiz.questions.map(redact);
	}
	return { course, progress: progress(id,key), certificate: certificate(id,key) };
}

function issue(id, course, issuer, note = '', manual = false) {
	const db = getDb();
	const key = course.course;
	const serial = randomUUID();
	db.prepare(`INSERT INTO training_completions(member_id,course,title,certificate,issuer,expires_at)
		VALUES(?,?,?,?,?,datetime('now',?)) ON CONFLICT(member_id,course) DO UPDATE SET
		completed_at=CURRENT_TIMESTAMP,title=excluded.title,certificate=excluded.certificate,issuer=excluded.issuer,
		expires_at=excluded.expires_at,revoked_at=NULL`)
		.run(id,key,course.title,serial,issuer,course.valid_days ? '+' + course.valid_days + ' days' : null);
	db.prepare(`INSERT INTO course_progress(member_id,course,state,feedback) VALUES(?,?,'certified',?)
		ON CONFLICT(member_id,course) DO UPDATE SET state='certified',revision=revision+1,
		feedback=excluded.feedback,score=CASE WHEN ? THEN NULL ELSE score END,
		updated_at=CURRENT_TIMESTAMP`).run(id,key,manual ? null : note,Number(manual));
	logActivity(id,'Certification issued',[course.title,key,serial,issuer,note].filter(Boolean).join(' · '));
	return { message: 'Certification issued.' };
}

// All progress transitions run inside one transaction. Neither identity nor the next
// lesson, passing score or practical requirement comes from the browser.
export function study(id, key, form) {
	const db = getDb();
	return db.transaction(() => {
		const course = published(key);
		check(course, 'This course is no longer available.');
		const p = progress(id,key);
		const op = form.get('operation');
		check(certificate(id,key)?.validity !== 'Valid' && (p?.revision ?? 0) === Number(form.get('revision')),
			'Your progress changed. Refresh the course to continue.');
		if (op === 'start') {
			check(!p || p.state === 'certified', 'Continue your existing enrollment.');
			db.prepare(`INSERT INTO course_progress(member_id,course,state) VALUES(?,?,'studying')
				ON CONFLICT(member_id,course) DO UPDATE SET state='studying',done=0,score=NULL,feedback=NULL,
				module_results='{}',attempts=0,revision=revision+1,updated_at=CURRENT_TIMESTAMP`).run(id,key);
			return { message: 'Enrollment saved.' };
		}
		check(p && ['studying','returned'].includes(p.state), 'Start the course or wait for review.');
		const { required } = courseOutline(course,p);
		let moduleQuiz, review;
		if (p.state === 'returned') {
			check(op === 'resubmit', 'Request a new practical review.');
		} else if (required?.kind === 'lesson') {
			check(op === 'lesson' && form.get('index') === String(required.index),'Complete the current lesson first.');
			db.prepare(`UPDATE course_progress SET done=done+1,revision=revision+1,updated_at=CURRENT_TIMESTAMP
				WHERE member_id=? AND course=?`).run(id,key);
			p.done++;
			if (courseOutline(course,p).required) return { message: 'Lesson completed.' };
		} else {
			check(required?.kind === 'quiz' && op === 'quiz' && form.get('quizId') === (required.quizId ?? null),
				'Complete the current quiz first.');
			const responses = required.questions.map((q,i) => form.getAll('answer-'+i));
			const { score, invalid } = gradeQuiz(required.questions, responses);
			check(invalid === undefined, 'Answer every question. Check question '+(invalid+1)+'.');
			const complete = score >= required.passing;
			const rows = quizFeedback(required.questions,responses,required.feedback);
			if (rows) review = { title:required.title, position:required.position, score, complete, rows };
			if (required.quizId) {
				p.module_results[required.quizId] = { score, attempts: (required.result?.attempts || 0) + 1, complete };
				db.prepare(`UPDATE course_progress SET module_results=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP
					WHERE member_id=? AND course=?`).run(JSON.stringify(p.module_results),id,key);
				moduleQuiz = required.title + (required.passing ? ' passed' : ' completed') + ' · ' + score + '%';
			} else {
				db.prepare(`UPDATE course_progress SET score=?,attempts=attempts+1,revision=revision+1,
					updated_at=CURRENT_TIMESTAMP WHERE member_id=? AND course=?`).run(score,id,key);
			}
			if (!complete) return { retry: 'You scored '+score+'%. Review the lessons and try again.', review };
			if (required.quizId && courseOutline(course,p).required) return { moduleQuiz, review };
		}
		if (!course.practical) return { ...issue(id,course,'Online course'), moduleQuiz, review };
		db.prepare(`UPDATE course_progress SET state='pending',revision=revision+1,updated_at=CURRENT_TIMESTAMP
			WHERE member_id=? AND course=?`).run(id,key);
		logActivity(id,'Practical review requested',course.title);
		return { message: 'Sent for instructor review.', moduleQuiz, review };
	}).immediate();
}

export function reviewTraining(actor, form) {
	check(actor.admin || actor.instructor);
	const db = getDb();
	const id = Number(form.get('member'));
	const key = String(form.get('course') || '');
	check(id !== actor.id, 'Another instructor must review your own training.');
	check(db.prepare('SELECT 1 FROM users WHERE id=? AND archived_at IS NULL').get(id),'Member unavailable.');
	const op = form.get('operation');
	const note = String(form.get('note') || '').trim();
	check(note.length <= 500 && (note || op === 'approve'), 'Enter a reason or feedback of up to 500 characters.');
	const old = certificate(id,key);
	if (op === 'revoke') {
		check(actor.admin);
		check(old?.validity === 'Valid' && old.certificate === form.get('certificate'), 'Certification has changed.');
		db.prepare('UPDATE training_completions SET revoked_at=CURRENT_TIMESTAMP WHERE member_id=? AND course=?').run(id,key);
		logActivity(id,'Certification revoked',[old.title,old.certificate,actor.label,note].join(' · '));
		return { message: 'Certification revoked. Independent machine sign-offs still apply.' };
	}
	const course = published(key);
	check(course && old?.validity !== 'Valid', 'Select a published course without an active certification.');
	if (op === 'manual') return issue(id,course,'Verified by '+actor.label,note,true);
	const p = progress(id,key);
	check(course.practical && p?.state === 'pending' && p.revision === Number(form.get('revision')),
		'This request has already been handled or changed.');
	if (op === 'approve') return issue(id,course,'Approved by '+actor.label,note);
	check(op === 'return','Choose a review decision.');
	db.prepare(`UPDATE course_progress SET state='returned',feedback=?,revision=revision+1,
		updated_at=CURRENT_TIMESTAMP WHERE member_id=? AND course=?`).run(note,id,key);
	logActivity(id,'Further practice requested',[course.title,actor.label,note].join(' · '));
	return { message: 'Feedback saved. The learner can request another review.' };
}
