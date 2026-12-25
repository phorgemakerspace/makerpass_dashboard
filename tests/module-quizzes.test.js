import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moduleQuiz, questionCount, publishingIssues } from '../src/lib/course-content.js';
import { courseOutline } from '../src/lib/course-outline.js';

process.env.DB_PATH = ':memory:';
const { createCourse, editorCourse, saveCourse, studio } = await import('../src/lib/server/courses.js');
const { catalog, learnerCourse, study, reviewTraining } = await import('../src/lib/server/lms.js');
const { saveMember } = await import('../src/lib/server/members.js');
const admin = { admin:true, id:null, label:'Admin' };
const form = data => new URLSearchParams(data);
const question = (correct = 1) => ({ prompt:'Which?', choices:['A','B'], correct });
const lesson = { title:'Instructions', blocks:[{type:'text',text:'Read this.'}] };
let seq = 0;
function fixture() {
	const id = saveMember(form({name:'Member',email:'member'+(++seq)+'@example.org'})).id;
	const key = createCourse(admin);
	const first = moduleQuiz(50,[question(), question(0)]);
	first.title = 'Check your work';
	const second = moduleQuiz(0,[question()]);
	const content = { modules:[{title:'Design',lessons:[lesson],quiz:first},
		{title:'Build',lessons:[lesson],quiz:second}], quiz:[question()] };
	const save = (operation = 'publish', extra = {}) => saveCourse(admin,key,form({operation,
		title:'Workshop',summary:'',days:0,passing:100,revision:editorCourse(admin,key).revision,
		content:JSON.stringify(content), ...extra}));
	const view = () => learnerCourse(id,key);
	const outline = () => courseOutline(view().course,view().progress,view().certificate);
	const send = (operation,fields={}) => study(id,key,form({operation,revision:view().progress?.revision || 0,...fields}));
	const answer = (quiz, a=1, b=1) => send('quiz',{quizId:quiz.id,'answer-0':a,'answer-1':b});
	return { key, id, first, second, content, save, view, outline, send, answer };
}

test('an existing final-only enrollment upgrades without losing attempts or saved progress', async () => {
	const { getDb } = await import('../src/lib/database.js');
	const { initializeLearning } = await import('../src/lib/learning-schema.js');
	const { content, save, view, send } = fixture();
	content.modules = [{title:'Original module',lessons:[lesson]}];
	save();
	send('start');
	send('lesson',{index:0});
	assert.ok(send('quiz',{'answer-0':0}).retry);
	const before = view().progress;
	const db = getDb();
	// Recreate the previous schema in this test's in-memory database.
	db.exec('ALTER TABLE course_progress DROP COLUMN module_results');
	initializeLearning(db);
	initializeLearning(db);
	assert.deepEqual(view().progress,before);
	send('quiz',{'answer-0':1});
	assert.equal(view().certificate.validity,'Valid');
});

test('module quizzes, final exam, and review are sequential and graded independently', () => {
	const { key, id, first, second, save, view, outline, send, answer } = fixture();
	save('publish',{practical:1});
	assert.equal(catalog(id).courses.find(c => c.course === key).module_quizzes,2);
	assert.ok(!JSON.stringify(view()).includes('"correct"'));
	assert.equal(editorCourse(admin,key).content.modules[0].quiz.questions[0].correct,1);
	send('start');
	assert.throws(() => answer(first));
	send('lesson',{index:0});
	assert.equal(outline().current.title, first.title);
	assert.equal(outline().activities,5);
	assert.equal(outline().completed,1);
	assert.equal(outline().groups[1].lessons[0].locked,true);
	assert.throws(() => send('lesson',{index:1}));
	assert.throws(() => answer(second));
	assert.throws(() => send('quiz',{'answer-0':1}));
	assert.throws(() => send('quiz',{quizId:first.id,'answer-0':1}),/every question/);
	const revision = view().progress.revision;
	assert.match(answer(first,0,1).retry,/0%/);
	assert.throws(() => send('quiz',{revision,quizId:first.id,'answer-0':1,'answer-1':0}),/changed/);
	assert.equal(outline().current.result.attempts,1);
	assert.match(answer(first).moduleQuiz,/50%/);
	assert.equal(catalog(id).courses.find(c => c.course === key).passed_modules,1);
	assert.equal(outline().completed,2);
	assert.equal(outline().groups[0].done,2);
	assert.equal(outline().current.index,1);
	assert.equal(outline().groups[0].quiz.complete,true);
	assert.equal(view().progress.score,null);
	send('lesson',{index:1});
	assert.equal(outline().current.quizId,second.id);
	assert.match(answer(second,0).moduleQuiz,/0%/);
	assert.equal(outline().current.title,'Final quiz');
	assert.throws(() => answer(second));
	assert.ok(send('quiz',{'answer-0':0}).retry);
	assert.equal(view().progress.state,'studying');
	send('quiz',{'answer-0':1});
	assert.equal(outline().current.kind,'review');
	const row = studio(admin).progress.find(p => p.course === key);
	assert.deepEqual(row.quiz_results.map(r => [r.module,r.score,r.attempts]),[[1,50,2],[2,0,1]]);
	assert.equal(row.attempts,2);
	assert.equal(row.score,100);
	reviewTraining(admin,form({member:id,course:key,operation:'approve',revision:row.revision}));
	assert.equal(view().certificate.validity,'Valid');
});

test('a last module quiz can certify on its own and retraining clears the results', () => {
	const { first, content, save, view, outline, send, answer } = fixture();
	content.modules.pop();
	content.quiz = [];
	save();
	send('start');
	send('lesson',{index:0});
	assert.equal(view().certificate,undefined);
	assert.ok(answer(first,0,1).retry);
	save('update');
	assert.equal(outline().current.result.attempts,1);
	assert.equal(view().progress.done,1);
	answer(first);
	assert.equal(view().certificate.validity,'Valid');
	save('update',{recertify:1});
	assert.equal(view().certificate.validity,'Expired');
	assert.deepEqual(view().progress.module_results,{});
	send('start');
	assert.equal(outline().current.index,0);
});

test('unchanged quizzes follow a moved module and edited questions become due again', () => {
	const { first, second, content, save, view, outline, send, answer } = fixture();
	save();
	send('start');
	send('lesson',{index:0});
	answer(first);
	send('lesson',{index:1});
	content.modules.reverse();
	save('update');
	assert.equal(outline().current.quizId, second.id);
	answer(second);
	assert.equal(outline().current.title,'Final quiz');
	assert.ok(send('quiz',{'answer-0':0}).retry);
	first.questions[0].correct = 0;
	save('update');
	assert.equal(outline().current.quizId,first.id);
	assert.equal(outline().current.result,undefined);
	assert.equal(view().progress.module_results[second.id].complete,true);
	delete content.modules[1].quiz;
	content.quiz = [];
	save('update');
	assert.equal(outline().current.index,1);
	assert.equal(view().progress.score,null);
	send('lesson',{index:1});
	assert.equal(view().certificate.validity,'Valid');
});

test('module quiz validation, private drafts and copies preserve the course-wide limits', () => {
	const { key, first, second, content, save, view } = fixture();
	assert.equal(questionCount(content),4);
	const original = second.id;
	second.id = first.id;
	assert.throws(() => save('save'),/unique ID/);
	second.id = original;
	first.passing = 101;
	assert.throws(() => save('save'),/pass mark/);
	first.passing = 75;
	first.questions[0].correct = null;
	assert.equal(publishingIssues(content)[0].target,first);
	save('save');
	assert.throws(() => save(),/Module 1 quiz.*correct answer/);
	first.questions[0].correct = 0;
	save();
	const copy = editorCourse(admin,createCourse(admin,key));
	assert.deepEqual(copy.content,content);
	first.questions = [];
	save('revise');
	assert.equal(view().course.content.modules[0].quiz.questions.length,2);
	assert.throws(() => save('update'),/Add a question/);
	first.questions = Array(99).fill(question());
	assert.throws(() => save('revise'),/100 questions/);
});
