import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

process.env.DB_PATH = ':memory:';
const { getDb, resourceDb } = await import('../src/lib/database.js');
const { assignRoles, createCourse, editorCourse, roles, saveCourse, studio } = await import('../src/lib/server/courses.js');
const { catalog, learnerCourse, study, reviewTraining, completions } = await import('../src/lib/server/lms.js');
const { learner, staff } = await import('../src/lib/server/learning-routes.js');
const { startSession } = await import('../src/lib/server/portal.js');
const { configureTraining, updateTraining, memberTraining } = await import('../src/lib/server/training.js');
const { saveMember } = await import('../src/lib/server/members.js');
const { scanCard, previewCard } = await import('../src/lib/access.js');
const { submitJob } = await import('../src/lib/server/jobs.js');

const db = getDb();
const admin = { id:null, label:'Admin', admin:true, creator:true, instructor:true };
const form = data => new URLSearchParams(data);
const content = {
	modules: [{ title:'Intro', lessons:[{title:'Part 1',body:'Read this.',media:'link',url:''}] }],
	quiz: [{prompt:'Which?',choices:['One','Two'],correct:1}]
};
const setup = extra => form({operation:'publish',revision:1,title:'Workshop',summary:'Overview',days:30,
	passing:90,practical:'on',content:JSON.stringify(content),...extra});
let reader, qr, id, instructor, creator, key;
beforeEach(() => {
	db.exec(`DELETE FROM portal_sessions; DELETE FROM member_activity; DELETE FROM machine_jobs;
		DELETE FROM training_completions; DELETE FROM course_progress; DELETE FROM courses WHERE course!='getting-started-v1';
		DELETE FROM resources; DELETE FROM users;`);
	reader = resourceDb.create({type:'machine',name:'Mill'});
	qr = resourceDb.create({type:'machine',manual_usage:true,name:'Saw'});
	id = saveMember(form({name:'Learner',email:'student@example.org',rfid:'ABC12345',resource_permissions:reader.lastInsertRowid})).id;
	instructor = { id:saveMember(form({name:'Teacher',email:'teacher@example.org'})).id, admin:false, instructor:true,creator:false,label:'Teacher' };
	creator = { id:saveMember(form({name:'Author',email:'author@example.org'})).id, admin:false, instructor:false, creator:true };
	key = createCourse(creator);
});
const course = () => learnerCourse(id,key);
const advance = (operation, extra={}) => study(id,key,form({operation,revision:course()?.progress?.revision || 0,...extra}));
const decision = (actor,operation,extra={}) => db.transaction(() => reviewTraining(actor,form({
	member:id,course:key,revision:course()?.progress?.revision || 0,operation,...extra
})))();
function link() {
	for (const machine of [reader,qr]) configureTraining(machine.resourceId,form({operation:'add',catalog:'yes',course:key}));
}
const granted = () => previewCard(reader.resourceId,'ABC12345').granted;
const job = () => submitJob(qr.resourceId,id,form({minutes:5,request_id:randomUUID()}));

test('member sessions cannot gain administrator or self-review permissions, role changes take effect immediately', () => {
	const cookies = {get:()=>start};
	const start = startSession('author@example.org',creator.id);
	assert.equal(learner(cookies).id,creator.id);
	assert.throws(() => staff(cookies,false));
	assert.throws(() => staff(cookies,true));
	assert.throws(() => assignRoles(creator,form({member:creator.id,instructor:1})));
	assignRoles(admin,form({member:creator.id,creator:1}));
	assert.deepEqual(roles(creator.id),{creator:true,instructor:false});
	assert.equal(staff(cookies,false).creator,true);
	assert.deepEqual(studio(staff(cookies,false)).people,[]);
	assert.throws(() => decision(creator,'manual',{note:'x'}));
	assert.throws(() => createCourse(instructor));
	saveCourse(admin,key,setup());
	assert.throws(() => decision(instructor,'manual',{member:instructor.id,note:'x'}));
	assignRoles(admin,form({member:creator.id}));
	assert.throws(() => staff(cookies,false));
	assignRoles(admin,form({member:creator.id,instructor:1}));
	assert.equal(staff(cookies,false).instructor,true);
	db.exec("UPDATE users SET email='new@example.org' WHERE email='author@example.org'");
	assert.equal(roles(creator.id).instructor,false);
	assert.throws(() => learner(cookies));
});

test('draft ownership, validation, publication locks, duplication, archive and restore', () => {
	assert.equal(course(),null);
	assert.throws(() => link());
	assert.throws(() => editorCourse({...creator,id:instructor.id},key));
	assert.throws(() => saveCourse(creator,key,setup()));
	const unsafe = structuredClone(content);
	unsafe.modules[0].lessons[0].url='javascript:bad';
	assert.throws(() => saveCourse(admin,key,setup({content:JSON.stringify(unsafe)})));
	assert.throws(() => saveCourse(admin,key,setup({days:-1})));
	assert.throws(() => saveCourse(admin,key,setup({passing:0})));
	saveCourse(creator,key,setup({operation:'save'}));
	assert.throws(() => saveCourse(admin,key,setup()));
	saveCourse(admin,key,setup({revision:2}));
	assert.equal(course().course.valid_days,30);
	assert.ok(!JSON.stringify(course()).includes('"correct"'));
	assert.throws(() => editorCourse(creator,key));
	assert.throws(() => createCourse(creator,key));
	assert.throws(() => saveCourse(admin,key,setup({operation:'save',revision:3})));
	const duplicate = createCourse(admin,key);
	assert.notEqual(duplicate,key);
	assert.equal(editorCourse(admin,duplicate).status,'draft');
	assert.deepEqual(editorCourse(admin,duplicate).content,content);
	saveCourse(admin,key,form({operation:'archive',revision:3}));
	assert.equal(course(),null);
	assert.throws(() => advance('start'));
	saveCourse(admin,key,form({operation:'restore',revision:4}));
	link();
	assert.throws(() => saveCourse(admin,key,form({operation:'archive',revision:5})));
});

test('quiz, return, approval, expiry and revocation govern both readers and job forms', () => {
	saveCourse(admin,key,setup());
	link();
	assert.equal(granted(),false);
	assert.equal(job(),false);
	advance('start');
	assert.throws(() => advance('quiz',{'answer-0':1}));
	assert.throws(() => advance('lesson',{index:1}));
	advance('lesson',{index:0});
	assert.throws(() => study(id,key,form({operation:'lesson',revision:1,index:0})));
	assert.ok(advance('quiz',{'answer-0':0,score:100}).retry);
	assert.equal(course().progress.score,0);
	assert.throws(() => decision(instructor,'approve'));
	advance('quiz',{'answer-0':1});
	assert.equal(studio(instructor).progress[0].state,'pending');
	assert.equal(job(),false);
	assert.equal(granted(),false);
	const revision = course().progress.revision;
	decision(instructor,'return',{note:'Try again'});
	assert.equal(course().progress.feedback,'Try again');
	advance('resubmit');
	assert.throws(() => decision(instructor,'approve',{revision}));
	decision(instructor,'approve');
	assert.throws(() => decision(instructor,'approve'));
	assert.equal(granted(),true);
	assert.equal(job(),true);
	assert.equal(scanCard(reader.resourceId,'ABC12345',{manageSession:true}).type,'session_started');
	const old = completions(id)[0];
	assert.equal(old.validity,'Valid');
	assert.ok(old.expires_at);
	db.exec("UPDATE training_completions SET expires_at=datetime('now','-1 day')");
	assert.equal(catalog(id).training[0].validity,'Expired');
	assert.equal(granted(),false);
	assert.equal(job(),false);
	assert.equal(scanCard(reader.resourceId,'ABC12345',{manageSession:true}).type,'session_ended');
	advance('start');
	assert.equal(course().progress.done,0);
	decision(instructor,'manual',{note:'Equivalent certificate #7'});
	const certificate = completions(id)[0].certificate;
	assert.notEqual(certificate,old.certificate);
	assert.throws(() => decision(admin,'revoke',{certificate:old.certificate,note:'Old form'}));
	assert.throws(() => decision(instructor,'revoke',{certificate,note:'No'}));
	assert.equal(granted(),true);
	decision(admin,'revoke',{certificate,note:'Retake'});
	assert.equal(granted(),false);
	assert.equal(job(),false);
	assert.equal(completions(id)[0].validity,'Revoked');
});

test('manual machine sign-offs respect course validity and stay scoped to one requirement', () => {
	saveCourse(admin,key,setup());
	link();
	const record = memberTraining(id,true).find(r => r.machine_key === reader.resourceId);
	const verify = () => updateTraining({memberId:id},form({machine:reader.resourceId,requirement:record.requirement_id,operation:'approve'}));
	verify();
	assert.equal(granted(),true);
	assert.equal(job(),false);
	assert.ok(memberTraining(id,true).find(r => r.trained).expires_at);
	db.exec("UPDATE training_signoffs SET expires_at=datetime('now','-2 days')");
	assert.equal(granted(),false);
	verify();
	assert.equal(granted(),true);
});

test('online-only quiz awards a certificate automatically, without adding machine permissions', () => {
	const data = setup({days:0});
	data.delete('practical');
	saveCourse(admin,key,data);
	link();
	advance('start');
	advance('lesson',{index:0});
	advance('quiz',{'answer-0':1});
	assert.equal(completions(id)[0].expires_at,null);
	assert.equal(granted(),true);
	db.exec('DELETE FROM user_resources');
	assert.equal(granted(),false);
});
