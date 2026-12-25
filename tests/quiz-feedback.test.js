import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moduleQuiz } from '../src/lib/course-content.js';
import { changeType, choiceLabel, quizFeedback, quizField } from '../src/lib/quiz.js';

process.env.DB_PATH = ':memory:';
const { createCourse, editorCourse, saveCourse } = await import('../src/lib/server/courses.js');
const { learnerCourse, study } = await import('../src/lib/server/lms.js');
const { saveMember } = await import('../src/lib/server/members.js');
const admin = { admin:true, id:null, label:'Admin' };
const form = data => new URLSearchParams(data);
const question = {type:'short', prompt:'File format?', correct:['SVG','Scalable vector graphics'], explanation:'Use vector artwork.'};
const lesson = {title:'Files',blocks:[{type:'text',text:'Read the brief.'}]};
function setup() {
	const key = createCourse(admin);
	const {id} = saveMember(form({name:'Reader',email:key+'@example.org'}));
	const quiz = moduleQuiz(100,[{...question}]);
	const content = { modules:[{title:'Artwork',lessons:[lesson],quiz}],quiz:[{...question}] };
	const save = (operation='publish') => saveCourse(admin,key,form({operation,revision:editorCourse(admin,key).revision,
		title:'Badge',days:0,summary:'',passing:100,content:JSON.stringify(content)}));
	const view = () => learnerCourse(id,key);
	const send = (operation,fields={}) => study(id,key,form({operation,revision:view().progress?.revision || 0,...fields}));
	const start = () => { send('start'); send('lesson',{index:0}); };
	return {quiz,content,save,view,send,start,id,key};
}

test('only enabled fields are returned on a valid module or final quiz submission', () => {
	const {quiz,content,save,view,send,start} = setup();
	quiz.feedback = { results:true, explanations:true };
	content.feedback = { answers:true };
	save();
	start();
	assert.doesNotMatch(JSON.stringify(view()),/Scalable vector|Use vector artwork/);
	assert.throws(() => send('quiz',{quizId:quiz.id}),/Answer every question/);
	const failed = send('quiz',{quizId:quiz.id,'answer-0':'PDF',answers:true});
	assert.ok(failed.retry);
	assert.deepEqual(failed.review.rows,[{number:1,prompt:question.prompt,response:'PDF',right:false,explanation:question.explanation}]);
	assert.doesNotMatch(JSON.stringify(failed),/SVG/);
	const passed = send('quiz',{quizId:quiz.id,'answer-0':'svg'});
	assert.ok(passed.review.complete);
	assert.equal(passed.review.rows[0].right,true);
	const final = send('quiz',{'answer-0':'SVG'});
	assert.deepEqual(final.review.rows,[{number:1,prompt:question.prompt,solution:'SVG / Scalable vector graphics'}]);
	assert.equal(view().certificate.validity,'Valid');
	assert.doesNotMatch(JSON.stringify(view()),/Use vector artwork|Scalable vector|PDF/);
});

test('default score-only, independent explanation controls, and feedback edits preserve progress', () => {
	const {quiz,content,save,view,send,start} = setup();
	save();
	start();
	const result = send('quiz',{quizId:quiz.id,'answer-0':'SVG'});
	assert.equal(result.review,undefined);
	assert.equal(send('quiz',{'answer-0':'bad'}).review,undefined);
	quiz.questions[0].explanation = 'Think about resizing.';
	content.quiz[0].explanation = 'Review the file extension.';
	content.feedback = {explanations:true};
	save('update');
	assert.equal(view().progress.module_results[quiz.id].complete,true);
	assert.equal(view().progress.attempts,1);
	assert.deepEqual(send('quiz',{'answer-0':'bad'}).review.rows,
		[{number:1,prompt:question.prompt,explanation:content.quiz[0].explanation}]);
	assert.equal(changeType(question,'boolean').explanation,question.explanation);
	content.feedback.answers = 'false';
	assert.throws(() => save('update'),/feedback settings/);
	content.feedback.answers = false;
	content.quiz[0].explanation = 'x'.repeat(3001);
	assert.throws(() => save('update'),/length/);
});

test('solutions are readable for each choice and numeric type, including zero', () => {
	const rows = quizFeedback([
		{prompt:'One',choices:['X','Y'],correct:0},
		{type:'multiple',prompt:'Several',choices:['X','Y','Z'],correct:[0,2]},
		{type:'boolean',prompt:'Fact',choices:['True','False'],correct:1},
		{type:'numeric',prompt:'Measurement',correct:0,tolerance:0.1}
	],[['1'],['1','2'],['0'],['0']],{results:true,answers:true});
	assert.deepEqual(rows.map(r=>r.solution),['X','X, Z','False','0 ± 0.1']);
	assert.deepEqual(rows.map(r=>r.right),[false,false,false,true]);
});

const page = (...content) => ({ type:'page',doc:{type:'doc',content} });
const paragraph = text => ({type:'paragraph',content:[{type:'text',text,marks:[{type:'bold'}]}]});
const picture = name => ({type:'media',attrs:{resource:{
	type:'image',url:'https://example.org/'+name+'.png',alt:name,label:'',align:'center',width:45,wrap:false
}}});

test('image-only quiz fields and mixed answers are graded by index and feedback remains private', () => {
	const {quiz,content,save,view,send,start,id,key} = setup();
	const prompt = page(picture('Diagram'));
	const choices = [page(picture('Left')),page(picture('Right')),'Both'];
	const explanation = page({type:'note',content:[paragraph('Review the diagram.'),picture('Solution')]});
	quiz.questions = [{prompt,choices,correct:1,explanation}];
	quiz.feedback = {results:true,answers:true};
	content.quiz = [{prompt:page(paragraph('Select two.')),choices,type:'multiple',correct:[0,2],explanation}];
	content.feedback = {answers:true,explanations:true,results:true};
	save();
	start();
	const before = view().course.content;
	assert.deepEqual(before.modules[0].quiz.questions,[{prompt,choices}]);
	assert.doesNotMatch(JSON.stringify(before),/Solution|Review the diagram|"correct"/);
	const retry = send('quiz',{quizId:quiz.id,'answer-0':'0'});
	assert.deepEqual(retry.review.rows,[{number:1,prompt,right:false,response:[choices[0]],solution:choices[1]}]);
	assert.doesNotMatch(JSON.stringify(retry),/Solution|Review the diagram/);
	send('quiz',{quizId:quiz.id,'answer-0':'1'});
	assert.equal(send('quiz',{'answer-0':'1'}).review.rows[0].right,false);
	content.quiz[0].explanation = page(paragraph('Updated feedback'));
	save('update');
	assert.equal(view().progress.attempts,1);
	assert.equal(view().progress.module_results[quiz.id].complete,true);
	assert.doesNotMatch(JSON.stringify(view()),/Updated feedback/);
	const fields = form({operation:'quiz',revision:view().progress.revision});
	fields.append('answer-0','2');
	fields.append('answer-0','0');
	const [row] = study(id,key,fields).review.rows;
	assert.equal(row.right,true);
	assert.deepEqual(row.solution,[choices[0],'Both']);
	assert.deepEqual(row.response,['Both',choices[0]]);
	assert.deepEqual(row.explanation,content.quiz[0].explanation);
});

test('quiz fields validate rich formatting, content, lengths and distinct choices', () => {
	const {quiz,save} = setup();
	const q = {prompt:page(paragraph('Read this.')),choices:[page(picture('A')),'B'],correct:1};
	quiz.questions = [q];
	q.explanation = page({type:'script'});
	assert.throws(() => save(),/structure/);
	q.explanation = page(paragraph('x'.repeat(3001)));
	assert.throws(() => save(),/3000/);
	q.explanation = page(picture(''));
	assert.throws(() => save(),/Describe/);
	delete q.explanation;
	q.choices[1] = page({...picture('A')});
	q.choices[1].doc.content[0].attrs.resource.width = 30;
	assert.throws(() => save(),/distinct answers/);
	q.choices[1] = page({type:'paragraph'});
	assert.throws(() => save(),/Fill in all answers/);
	q.choices[1] = 'B';
	q.prompt = page({type:'divider'});
	assert.throws(() => save(),/Enter a question/);
	q.prompt = page(picture('Diagram'));
	q.prompt.doc.content[0].attrs.resource.url = 'javascript:alert(1)';
	assert.throws(() => save(),/HTTPS/);
});

test('plain fields round-trip as strings and image-only choices have a spoken label', () => {
	const plain = page({type:'paragraph',content:[{type:'text',text:'One'},{type:'hard_break'},{type:'text',text:'Two'}]});
	assert.equal(quizField(plain.doc),'One\nTwo');
	const rich = page(paragraph('One'),picture('Badge'));
	assert.deepEqual(quizField(rich.doc),rich);
	assert.equal(choiceLabel(page(picture('Badge'))),'Badge');
	assert.equal(choiceLabel(rich),'One · Badge');
	const q = {prompt:rich,choices:[page(picture('A')),page(picture('B'))],correct:1,explanation:rich};
	assert.deepEqual(changeType(changeType(q,'multiple'),'single'),q);
});
