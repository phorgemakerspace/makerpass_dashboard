import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeType, newQuestion, gradeQuiz, answerIssues } from '../src/lib/quiz.js';
import { moduleQuiz, removeAnswer } from '../src/lib/course-content.js';

process.env.DB_PATH = ':memory:';
const { createCourse, editorCourse, saveCourse } = await import('../src/lib/server/courses.js');
const { learnerCourse, study } = await import('../src/lib/server/lms.js');
const { saveMember } = await import('../src/lib/server/members.js');
const admin = { admin:true, id:null, label:'Admin' };
const questions = [
	{ prompt:'Which file?', choices:['PNG','SVG'], correct:1 },
	{ type:'multiple', prompt:'Choose the vectors.', choices:['SVG','PNG','DXF'], correct:[0,2] },
	{ type:'boolean', prompt:'Can vectors scale?', choices:['True','False'], correct:0 },
	{ type:'short', prompt:'Name this format.', correct:['SVG','Scalable vector graphics'], caseSensitive:false },
	{ type:'numeric', prompt:'Width in mm?', correct:1, tolerance:0.1 }
];
const answers = [['1'],['2','0'],['0'],['  scalable   VECTOR graphics '],['1.1']];
const form = values => new URLSearchParams(values);
const save = (key,content,operation='publish') => saveCourse(admin,key,form({title:'File formats',summary:'',
	revision:editorCourse(admin,key).revision,operation,passing:100,days:0,content:JSON.stringify(content)}));
const unit = () => ({title:'Design',lessons:[{title:'Formats',blocks:[{type:'text',text:'Understanding formats.'}]}]});

test('all question types earn one point, multi-select is exact, and numeric tolerance is inclusive', () => {
	assert.equal(gradeQuiz(questions,answers).score,100);
	for (const selected of [['0'],['1','0','2']]) {
		assert.equal(gradeQuiz([questions[1]],[selected]).score,0);
	}
	assert.equal(gradeQuiz(questions,[...answers.slice(0,4),['0.899']]).score,80);
	assert.equal(gradeQuiz([{...questions[4],correct:0,tolerance:0}],[['0']]).score,100);
	assert.equal(gradeQuiz([{...questions[4],tolerance:0}],[['1.01']]).score,0);
	assert.equal(gradeQuiz([{...questions[3],caseSensitive:true}],[['svg']]).score,0);
	assert.equal(gradeQuiz([questions[3]],[['svg']]).score,100);
});

test('invalid, missing, duplicate, and out-of-range values are not attempts', () => {
	for (const [index,input] of [[0,[]],[0,['0','1']],[1,['0','0']],[1,['3']],[1,[]],[2,['2']],
		[3,['   ']],[3,['x'.repeat(501)]],[3,['a','b']],[4,['Infinity']],[4,['0x1']],[4,['1e500']],[4,['']]]) {
		const values = [...answers];
		values[index] = input;
		assert.equal(gradeQuiz(questions,values).invalid,index);
	}
});

test('type changes retain question text and compatible choices without inventing a key', () => {
	const multi = changeType(questions[0],'multiple');
	assert.deepEqual(multi.correct,[1]);
	assert.deepEqual(changeType(multi,'single'),questions[0]);
	assert.equal(changeType(questions[1],'single').correct,null);
	const edited = structuredClone(questions[1]);
	removeAnswer(edited,0);
	assert.deepEqual(edited.correct,[1]);
	assert.deepEqual(changeType(edited,'short'),newQuestion('short',edited.prompt));
	assert.ok(answerIssues({...questions[3],correct:['Yes',' yes ']}).length);
	assert.equal(answerIssues({...questions[3],caseSensitive:true,correct:['A','a']}).length,0);
});

test('mixed module and final quizzes keep keys private, enforce answers and match preview scores', () => {
	const key = createCourse(admin);
	const {id} = saveMember(form({name:'Learner',email:'mixed@example.org'}));
	const quiz = moduleQuiz(100,questions);
	save(key,{modules:[{...unit(),quiz}],quiz:questions});
	const view = () => learnerCourse(id,key);
	const content = view().course.content;
	assert.deepEqual(content.modules[0].quiz.questions,content.quiz);
	assert.deepEqual(content.quiz[3],{type:'short',prompt:questions[3].prompt,caseSensitive:false});
	assert.deepEqual(content.quiz[4],{type:'numeric',prompt:questions[4].prompt});
	assert.equal(JSON.stringify(content).includes('"correct"'),false);
	assert.deepEqual(editorCourse(admin,key).content.quiz,questions);
	const send = (operation,fields={},values=[]) => {
		const data = form({operation,revision:view().progress?.revision || 0,...fields});
		values.forEach((items,i) => items.forEach(v => data.append('answer-'+i,v)));
		return study(id,key,data);
	};
	send('start');
	send('lesson',{index:0});
	const fields = {quizId:quiz.id};
	assert.throws(() => send('quiz',fields,[answers[0],[],...answers.slice(2)]),/question 2/);
	assert.deepEqual(view().progress.module_results,{});
	assert.match(send('quiz',fields,[answers[0],['0'],...answers.slice(2)]).retry,/80%/);
	send('quiz',fields,answers);
	assert.equal(view().progress.module_results[quiz.id].score,100);
	assert.equal(view().progress.module_results[quiz.id].attempts,2);
	assert.equal(view().certificate,undefined);
	send('quiz',{},answers);
	assert.equal(view().progress.score,100);
	assert.equal(view().certificate.validity,'Valid');
});

test('invalid structures are rejected and incomplete keys can only be saved privately', () => {
	const key = createCourse(admin);
	for (const q of [{...questions[0],type:'unknown'},{...questions[1],correct:[2,2]},
		{...questions[1],correct:[-1]},{...questions[2],correct:2},{...questions[3],correct:['a',1]},
		{...questions[3],caseSensitive:'no'},{...questions[4],tolerance:-1},{...questions[4],correct:'1'}]) {
		assert.throws(() => save(key,{modules:[unit()],quiz:[q]},'save'));
	}
	for (const type of ['multiple','short','numeric','boolean']) {
		const content = {modules:[unit()],quiz:[newQuestion(type,'Draft')]};
		save(key,content,'save');
		assert.throws(() => save(key,content),/Question 1/);
	}
});
