import { answerIssues, fieldContent, newQuestion } from './quiz.js';

// Shared by the editor, the learner view and server-side publication checks.
export const limits = { modules: 30, lessons: 150, blocks: 60, questions: 100, characters: 500000 };
export const textTypes = {
	text: 'Text', heading: 'Heading', bullets: 'Bullet list', steps: 'Numbered steps',
	note: 'Note', warning: 'Safety warning'
};
export const mediaTypes = { image: 'Image', video: 'Video', document: 'Document', link: 'Link' };

export const chunkSize = 4 * 1024 * 1024;
export const uploads = {
	image: { mib: 10, extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp'] },
	video: { mib: 250, extensions: ['mp4', 'webm', 'mov'] },
	document: { mib: 25, extensions: ['pdf', 'txt', 'docx', 'pptx', 'xlsx'] }
};

export function mediaSource(block) {
	if (block.file && /^[a-f0-9-]{36}$/.test(block.file)) return '/learning/files/' + block.file;
	return validResource(block.url) ? block.url : '';
}

export function blankBlock(type) {
	if (type === 'image') return { type, url: '', label: '', alt: '' };
	return Object.hasOwn(mediaTypes, type) ? { type, url: '', label: '' } : { type, text: '' };
}

export const blankLesson = () => ({
	title: '', blocks: [{type:'page',doc:{type:'doc',content:[{type:'paragraph'}]}}]
});
export const blankModule = () => ({ title: '', lessons: [blankLesson()] });

// Keep results attached to the same quiz when authors move or rename modules.
export function quizId() {
	return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join('');
}

export function moduleQuiz(passing = 80, questions = [newQuestion()]) {
	return { id: quizId(), title: '', passing, questions };
}

export function questionCount({modules, quiz}) {
	return modules.reduce((n, m) => n + (m.quiz?.questions.length || 0), quiz.length);
}

// Convert legacy lessons only in the editor’s copy.
export function lessonBlocks(lesson) {
	if (lesson.blocks) return lesson.blocks;
	const blocks = [];
	if (lesson.body || !lesson.url) blocks.push({ type: 'text', text: lesson.body });
	if (lesson.url) {
		const block = { ...blankBlock(lesson.media), url: lesson.url };
		if (block.type === 'image') block.alt = lesson.title;
		blocks.push(block);
	}
	return blocks;
}

export function validResource(value) {
	if (typeof value !== 'string' || !/^https:\/\//i.test(value.trim()) || !URL.canParse(value)) return false;
	const url = new URL(value);
	return url.protocol === 'https:' && !url.username && !url.password;
}

// Build the player URL from a single video ID. Never embed arbitrary URLs,
// HTML, playlist parameters or tracking tokens pasted into a video block.
export function youtubeEmbed(value) {
	if (!validResource(value)) return '';
	const url = new URL(value);
	if (url.port) return '';
	const path = url.pathname.replace(/\/$/, '');
	let id;
	switch (url.hostname) {
		case 'youtu.be': case 'www.youtu.be':
			id = path.slice(1);
			break;
		case 'youtube.com': case 'www.youtube.com': case 'm.youtube.com': case 'music.youtube.com':
			id = path === '/watch' ? url.searchParams.get('v') : /^\/(?:embed|shorts|live)\/([^/]+)$/.exec(path)?.[1];
			break;
		case 'youtube-nocookie.com': case 'www.youtube-nocookie.com':
			id = /^\/embed\/([^/]+)$/.exec(path)?.[1];
			break;
	}
	if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id)) return '';
	const time = url.searchParams.get('start') || url.searchParams.get('t') || new URLSearchParams(url.hash.slice(1)).get('t');
	const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(time);
	const start = parts && (Number(parts[1] || 0)*3600 + Number(parts[2] || 0)*60 + Number(parts[3] || 0));
	return 'https://www.youtube-nocookie.com/embed/' + id +
		(Number.isSafeInteger(start) && start > 0 ? '?start=' + start : '');
}

// Called on structurally validated content on the server. Targets double as
// outline selections so authors can jump straight to unfinished work.
export function publishingIssues({ modules, quiz }) {
	const issues = [];
	const add = (target, where, message) => issues.push({ target, where, message });
	function checkField(value, target, where) {
		const {filled,media} = fieldContent(value);
		for (const resource of media) {
			if (!mediaSource(resource)) add(target, where, 'Choose a file or an HTTPS address for the embedded resource.');
			if (resource.type === 'image' && !resource.alt.trim()) add(target, where, 'Describe the image for screen readers.');
		}
		return filled;
	}
	function checkQuestions(questions, target, label) {
		questions.forEach((q, i) => {
			const where = label + ' · Question ' + (i + 1);
			if (!checkField(q.prompt,target,where)) add(target, where, 'Enter a question.');
			q.choices?.forEach((choice,j) => checkField(choice,target,where+' · Answer '+(j+1)));
			if (q.explanation) checkField(q.explanation,target,where+' · Explanation');
			for (const issue of answerIssues(q)) add(target, where, issue);
		});
	}
	if (!modules.length) add('details', 'Course', 'Add a module.');
	modules.forEach((m, i) => {
		const name = 'Module ' + (i + 1);
		if (!m.title.trim()) add(m, name, 'Enter a module title.');
		if (!m.lessons.length) add(m, name, 'Add a lesson.');
		m.lessons.forEach((lesson, j) => {
			const where = `Lesson ${i + 1}.${j + 1}`;
			if (!lesson.title.trim()) add(lesson, where, 'Enter a lesson title.');
			const blocks = lessonBlocks(lesson);
			if (!blocks.length) add(lesson, where, 'Add lesson content.');
			blocks.forEach((block, index) => {
				const label = where + ' · Block ' + (index + 1);
				if (block.type === 'page') {
					const filled = checkField(block,lesson,where);
					if (!filled && blocks.length === 1) add(lesson, where, 'Add lesson content.');
				} else if (Object.hasOwn(mediaTypes, block.type)) {
					if (!mediaSource(block)) add(lesson, label, block.type === 'link' ? 'Enter an HTTPS address without credentials.' : 'Upload a file or enter an HTTPS address without credentials.');
					if (block.type === 'image' && !block.alt.trim()) add(lesson, label, 'Describe the image for screen readers.');
				} else if (!block.text.trim()) add(lesson, label, 'Fill in or remove this empty block.');
			});
		});
		if (m.quiz) {
			const label = name + ' quiz';
			if (!m.quiz.questions.length) add(m.quiz, label, 'Add a question or remove this quiz.');
			if (!Number.isInteger(m.quiz.passing) || m.quiz.passing < 0 || m.quiz.passing > 100)
				add(m.quiz, label, 'Choose a completion rule and enter a valid pass mark.');
			checkQuestions(m.quiz.questions, m.quiz, label);
		}
	});
	checkQuestions(quiz, 'quiz', 'Final quiz');
	return issues;
}

// Deleting the keyed answer must never silently make another answer correct.
export function removeAnswer(q, index) {
	q.choices.splice(index, 1);
	if (q.type === 'multiple') q.correct = q.correct.filter(i => i !== index).map(i => i > index ? i-1 : i);
	else if (q.correct === index) q.correct = null;
	else if (q.correct > index) q.correct--;
}
