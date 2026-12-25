import { test } from 'node:test';
import assert from 'node:assert/strict';
import { courseOutline } from '../src/lib/course-outline.js';

const course = {
	practical: true,
	content: {
		modules: [
			{ title:'Design', lessons:[{title:'Sketch'}, {title:'Measure'}] },
			{ title:'Build', lessons:[{title:'Assemble'}] }
		],
		quiz: [{prompt:'Ready?', choices:['Yes','No']}]
	}
};
const study = done => courseOutline(course, { state:'studying', done });
const available = outline => outline.steps.filter(step => !step.locked).map(step => step.kind);

test('enrollment and lesson completion unlock only the next step across modules', () => {
	assert.deepEqual(available(courseOutline(course)), ['overview']);
	assert.deepEqual(available(study(0)), ['overview','lesson']);
	const outline = study(2);
	assert.equal(outline.current, outline.groups[1].lessons[0]);
	assert.equal(outline.current.index, 2);
	assert.equal(outline.current.title, 'Assemble');
	assert.deepEqual(outline.groups.map(g => g.done), [2,0]);
	assert.deepEqual(outline.steps.slice(1,4).map(s => s.complete), [true,true,false]);
	assert.ok(outline.finish.every(s => s.locked));
	assert.equal(study(3).current.kind, 'quiz');
});

test('practical review and certification keep earlier steps available', () => {
	for (const state of ['pending','returned']) {
		const outline = courseOutline(course, { state, done:3 });
		assert.equal(outline.current.kind, 'review');
		assert.equal(outline.finish[0].complete, true);
		assert.equal(outline.finish.at(-1).locked, true);
	}
	const certified = courseOutline(course, {state:'certified', done:0}, {validity:'Valid'});
	assert.equal(certified.current.kind, 'certificate');
	assert.equal(certified.done, 3);
	assert.ok(certified.steps.every(s => !s.locked));
	const expired = courseOutline(course, {state:'certified', done:3}, {validity:'Expired'});
	assert.deepEqual(available(expired), ['overview']);
	assert.equal(expired.done, 0);
});

test('optional requirements and unfinished previews never add phantom lessons', () => {
	const online = { practical:false, content:{modules:course.content.modules,quiz:[]} };
	assert.deepEqual(courseOutline(online).finish.map(s => s.kind), ['certificate']);
	const preview = courseOutline(course, null, null, true);
	assert.deepEqual(available(preview), ['overview','lesson','lesson','lesson','quiz']);
	assert.equal(preview.current.kind, 'overview');
	assert.equal(preview.done, 0);
	const empty = courseOutline({content:{modules:[],quiz:[]}}, null, null, true);
	assert.deepEqual(available(empty), ['overview']);
});
