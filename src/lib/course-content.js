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

export const blankLesson = () => ({ title: '', blocks: [blankBlock('text')] });
export const blankModule = () => ({ title: '', lessons: [blankLesson()] });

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
				if (Object.hasOwn(mediaTypes, block.type)) {
					if (!mediaSource(block)) add(lesson, label, block.type === 'link' ? 'Enter an HTTPS address without credentials.' : 'Upload a file or enter an HTTPS address without credentials.');
					if (block.type === 'image' && !block.alt.trim()) add(lesson, label, 'Describe the image for screen readers.');
				} else if (!block.text.trim()) add(lesson, label, 'Fill in or remove this empty block.');
			});
		});
	});
	quiz.forEach((q, i) => {
		const where = 'Question ' + (i + 1);
		const choices = q.choices.map(c => c.trim());
		if (!q.prompt.trim()) add('quiz', where, 'Enter a question.');
		if (choices.some(c => !c)) add('quiz', where, 'Fill in all answers.');
		else if (new Set(choices).size !== choices.length) add('quiz', where, 'Use distinct answers.');
		if (q.correct === null) add('quiz', where, 'Select the correct answer.');
	});
	return issues;
}

// Deleting the keyed answer must never silently make another answer correct.
export function removeAnswer(q, index) {
	q.choices.splice(index, 1);
	if (q.correct === index) q.correct = null;
	else if (q.correct > index) q.correct--;
}
