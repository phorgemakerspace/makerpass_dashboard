import { randomUUID } from 'node:crypto';
import { getDb } from '../database.js';
import { check, roles } from './courses.js';
import { logActivity } from './members.js';
import { memberTraining } from './training.js';

export function completions(id) {
	return getDb().prepare('SELECT * FROM certification_status WHERE member_id=? ORDER BY completed_at DESC').all(id);
}

export function catalog(id) {
	const courses = getDb().prepare(`SELECT c.course,c.title,c.summary,c.practical,c.valid_days,c.passing,
		json_array_length(c.content,'$.quiz') questions,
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
	return getDb().prepare('SELECT * FROM course_progress WHERE member_id=? AND course=?').get(id,key);
}

function certificate(id, key) {
	return getDb().prepare('SELECT * FROM certification_status WHERE member_id=? AND course=?').get(id,key);
}

export function learnerCourse(id, key) {
	const course = published(key);
	if (!course) return null;
	// An answer key is editor-only, including in SvelteKit's serialized page data.
	course.content.quiz = course.content.quiz.map(({prompt,choices}) => ({prompt,choices}));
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
				attempts=0,revision=revision+1,updated_at=CURRENT_TIMESTAMP`).run(id,key);
			return { message: 'Enrollment saved.' };
		}
		check(p && ['studying','returned'].includes(p.state), 'Start the course or wait for review.');
		const { modules, quiz } = course.content;
		const total = modules.reduce((sum,m) => sum+m.lessons.length,0);
		if (p.state === 'returned') {
			check(op === 'resubmit', 'Request a new practical review.');
		} else if (p.done < total) {
			check(op === 'lesson' && Number(form.get('index')) === p.done,'Complete the current lesson first.');
			db.prepare(`UPDATE course_progress SET done=done+1,revision=revision+1,updated_at=CURRENT_TIMESTAMP
				WHERE member_id=? AND course=?`).run(id,key);
			if (p.done+1 < total || quiz.length) return { message: 'Lesson completed.' };
		} else {
			check(op === 'quiz' && quiz.length, 'Complete the assessment.');
			const answers = quiz.map((q,i) => form.get('answer-'+i));
			check(answers.every((a,i) => /^[0-5]$/.test(a) && Number(a)<quiz[i].choices.length), 'Answer every question.');
			const hits = quiz.filter((q,i) => Number(answers[i]) === q.correct).length;
			const score = Math.floor(hits*100/quiz.length);
			db.prepare(`UPDATE course_progress SET score=?,attempts=attempts+1,revision=revision+1,
				updated_at=CURRENT_TIMESTAMP WHERE member_id=? AND course=?`).run(score,id,key);
			if (score < course.passing) return { retry: 'You scored '+score+'%. Review the lessons and try again.' };
		}
		if (!course.practical) return issue(id,course,'Online course');
		db.prepare(`UPDATE course_progress SET state='pending',revision=revision+1,updated_at=CURRENT_TIMESTAMP
			WHERE member_id=? AND course=?`).run(id,key);
		logActivity(id,'Practical review requested',course.title);
		return { message: 'Sent for instructor review.' };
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
