import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankBlock, lessonBlocks, limits, publishingIssues, removeAnswer, youtubeEmbed } from '../src/lib/course-content.js';

process.env.DB_PATH = ':memory:';
const { createCourse, editorCourse, saveCourse } = await import('../src/lib/server/courses.js');
const { catalog, learnerCourse } = await import('../src/lib/server/lms.js');
const admin = { admin: true, id: null };
const documentWith = (blocks, quiz = []) => ({
	modules: [{ title: 'Orientation', lessons: [{ title: 'Welcome', blocks }] }], quiz
});
const submit = (key, content, operation = 'publish', revision = 1) =>
	saveCourse(admin, key, new URLSearchParams({
		operation, revision, title: 'Visitor guide', summary: '', passing: 80, days: 0,
		content: JSON.stringify(content)
	}));

test('ordered lesson blocks survive editing, publication and duplication as a single lesson', () => {
	const key = createCourse(admin);
	const content = documentWith([
		{ type: 'heading', text: 'Arrival' },
		{ type: 'text', text: 'Check in at **reception**.' },
		{ type: 'image', url: 'https://example.org/photo.png', label: 'View reception', alt: 'Blue reception desk' },
		{ type: 'steps', text: 'Sign in\nCollect your badge' },
		{ type: 'bullets', text: 'Maps\nBrochures' },
		{ type: 'warning', text: 'Stay with your guide.' },
		{ type: 'video', url: 'https://example.org/intro.mp4', label: '' },
		{ type: 'note', text: 'Questions are welcome.' },
		{ type: 'document', url: 'https://example.org/guide.pdf', label: 'Visitor handbook' },
		{ type: 'link', url: 'https://example.org', label: 'Website' }
	], [{prompt: 'Where do you start?', choices: ['Reception', 'Office'], correct: 0}]);
	const saved = submit(key, content, 'save');
	assert.equal(saved.revision, 2);
	assert.equal(learnerCourse(1, key), null);
	assert.throws(() => submit(key, content, 'save'), /changed/);
	submit(key, content, 'publish', saved.revision);
	const learner = learnerCourse(1, key).course.content;
	assert.deepEqual(learner.modules, content.modules);
	assert.equal('correct' in learner.quiz[0], false);
	assert.equal(catalog(1).courses.find(c => c.course === key).total, 1);
	assert.deepEqual(editorCourse(admin, createCourse(admin, key)).content, content);
	assert.throws(() => submit(key, content, 'save', 3));
});

test('incomplete blocks and missing keys can be saved but prevent publishing', () => {
	const key = createCourse(admin);
	const content = documentWith([blankBlock('image'), blankBlock('note')], [
		{ prompt: 'Which?', choices: ['A', 'B'], correct: null }
	]);
	const issues = publishingIssues(content);
	assert.equal(issues.length, 4);
	assert.equal(issues[0].target, content.modules[0].lessons[0]);
	assert.equal(issues[3].target, 'quiz');
	submit(key, content, 'save');
	const blocks = content.modules[0].lessons[0].blocks;
	assert.throws(() => submit(key, content, 'publish', 2), /Lesson 1.1 · Block 1.*HTTPS/);
	blocks[0].url = 'https://example.org/photo.png';
	assert.throws(() => submit(key, content, 'publish', 2), /Describe the image/);
	blocks[0].alt = 'Visitor badge';
	assert.throws(() => submit(key, content, 'publish', 2), /Block 2/);
	blocks.pop();
	assert.throws(() => submit(key, content, 'publish', 2), /correct answer/);
	content.quiz[0].correct = 1;
	submit(key, content, 'publish', 2);
});

test('rejects malformed blocks, unsupported types, unsafe URLs and oversized lessons even in drafts', () => {
	const key = createCourse(admin);
	for (const blocks of [
		null, {}, [null], [{ type: 'html', text: 'x' }], [{ type: '__proto__', text: 'x' }],
		[{ type: 'text', text: 1 }], [{ type: 'heading', text: 'x'.repeat(201) }],
		Array(limits.blocks + 1).fill(blankBlock('note')),
		...['javascript:alert(1)', 'http://example.org', 'https://user:pass@example.org', '//example.org']
			.map(url => [{ ...blankBlock('link'), url }])
	]) {
		assert.throws(() => submit(key, documentWith(blocks), 'save'), { name: 'Error' });
	}
	assert.throws(() => submit(key, documentWith([])), /Add lesson content/);
	assert.equal(editorCourse(admin, key).revision, 1);
});

test('old lessons retain text, resource order and image descriptions without mutating stored content', () => {
	const lesson = { title: 'Desk', body: 'Look here', media: 'image', url: 'https://example.org/desk.jpg' };
	assert.deepEqual(lessonBlocks(lesson), [
		{ type: 'text', text: lesson.body },
		{ type: 'image', url: lesson.url, alt: 'Desk', label: '' }
	]);
	assert.equal('blocks' in lesson, false);
	assert.equal(lessonBlocks({ ...lesson, body: '' }).length, 1);
	assert.equal(lessonBlocks({ ...lesson, url: '' }).length, 1);
});

test('removing an answer preserves the selected choice or clears the key', () => {
	const q = { choices: ['A', 'B', 'C', 'D', 'E'], correct: 2 };
	removeAnswer(q, 0);
	assert.equal(q.choices[q.correct], 'C');
	removeAnswer(q, 3);
	assert.equal(q.choices[q.correct], 'C');
	removeAnswer(q, 1);
	assert.equal(q.correct, null);
});


test('YouTube video links use a fixed player origin and preserve only the video and start time', () => {
	const id = 'Abc_123-xyz';
	const player = 'https://www.youtube-nocookie.com/embed/' + id;
	for (const link of [
		'https://www.youtube.com/watch?v=' + id + '&list=example&autoplay=1',
		'https://youtube.com/shorts/' + id + '?si=tracking',
		'https://m.youtube.com/watch?v=' + id,
		'https://www.youtube.com/live/' + id + '/',
		'https://youtube.com/embed/' + id,
		'https://youtu.be/' + id, player
	]) assert.equal(youtubeEmbed(link),player);
	assert.equal(youtubeEmbed('https://youtu.be/' + id + '?t=1m25s&si=tracking'),player + '?start=85');
	assert.equal(youtubeEmbed(player + '?start=90&autoplay=1'),player + '?start=90');
	assert.equal(youtubeEmbed('https://youtube.com/watch?v=' + id + '#t=42s'),player + '?start=42');
});

test('external hosts, malformed URLs and playlist links never produce embedded frames', () => {
	for (const value of [
		'http://youtube.com/watch?v=Abc_123-xyz', 'https://youtu.be/short', 'https://youtube.com/playlist?list=Abc_123-xyz',
		'https://youtube.com.example.org/watch?v=Abc_123-xyz', 'https://foo@youtu.be/Abc_123-xyz',
		'https://youtu.be:1234/Abc_123-xyz', 'https://youtube.com/watch?v=Abc_123-xyz%2Fextra',
		'https://example.org/clip.mp4', '<iframe src="https://youtu.be/Abc_123-xyz">', '/learning/files/test', ''
	]) assert.equal(youtubeEmbed(value),'');
});
