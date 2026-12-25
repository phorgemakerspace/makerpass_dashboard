// Questions without a type are the original single-answer multiple choice format.
export const questionTypes = {
	single: 'Multiple choice',
	multiple: 'Select all that apply',
	boolean: 'True / false',
	short: 'Short answer',
	numeric: 'Numeric answer'
};

// Keep unformatted fields in their original string representation. Opening a
// legacy question or removing formatting shouldn't change its grading identity.
export function quizField(doc) {
	const [first] = doc.content;
	if (doc.content.length === 1 && first.type === 'paragraph' &&
		!first.content?.some(node => node.marks?.length)) {
		return first.content?.map(node => node.type === 'hard_break' ? '\n' : node.text).join('') ?? '';
	}
	return {type:'page',doc};
}

export function fieldContent(value) {
	if (typeof value === 'string') return {text:value,media:[],filled:!!value.trim()};
	const text = [], media = [];
	function visit(node) {
		if (node.type === 'text') text.push(node.text);
		if (node.type === 'hard_break') text.push('\n');
		if (node.type === 'media') media.push(node.attrs.resource);
		node.content?.forEach(visit);
		if (['paragraph','heading','subheading'].includes(node.type)) text.push('\n');
	}
	if (value?.type === 'page') visit(value.doc);
	const plain = text.join('').trimEnd();
	return {text:plain,media,filled:!!(plain.trim() || media.length)};
}

export function choiceLabel(value) {
	const {text,media} = fieldContent(value);
	return [text.trim(),...media.map(r => r.alt || r.label || r.filename || r.type)].filter(Boolean).join(' · ');
}

function choiceKey(value) {
	const {text,media,filled} = fieldContent(value);
	if (!filled) return '';
	// Equivalent choices stay duplicates even with different widths or alt text.
	return JSON.stringify([text.trim(),media.map(r => [r.file || r.url,r.label])]);
}

export function newQuestion(type = 'single', prompt = '') {
	switch (type) {
		case 'multiple': return { type, prompt, choices: ['', ''], correct: [] };
		case 'boolean': return { type, prompt, choices: ['True', 'False'], correct: null };
		case 'short': return { type, prompt, correct: [''], caseSensitive: false };
		case 'numeric': return { type, prompt, correct: null, tolerance: 0 };
		default: return { prompt, choices: ['', ''], correct: null };
	}
}

export function changeType(question, type) {
	if (type === (question.type ?? 'single')) return question;
	const next = newQuestion(type, question.prompt);
	if (question.explanation) next.explanation = question.explanation;
	// Moving between choice formats keeps the text. Multiple selected answers
	// cannot safely be reduced to one, so authors must select a new key.
	if (question.choices && (type === 'single' || type === 'multiple')) {
		next.choices = [...question.choices];
		if (type === 'multiple') next.correct = question.correct == null ? [] : [question.correct];
		else if (Array.isArray(question.correct)) next.correct = question.correct.length === 1 ? question.correct[0] : null;
		else next.correct = question.correct;
	}
	return next;
}

function normalize(text, caseSensitive) {
	const value = text.normalize('NFC').trim().replace(/\s+/gu, ' ');
	return caseSensitive ? value : value.toLowerCase();
}

export function answerIssues(q) {
	const issues = [];
	if (q.type === 'short') {
		const accepted = q.correct.map(value => normalize(value, q.caseSensitive));
		if (!accepted.length || accepted.some(value => !value)) issues.push('Enter each accepted answer or remove empty alternatives.');
		else if (new Set(accepted).size < accepted.length) issues.push('Use distinct accepted answers.');
	} else if (q.type === 'numeric') {
		if (!Number.isFinite(q.correct)) issues.push('Enter the correct number.');
		if (!Number.isFinite(q.tolerance) || q.tolerance < 0) issues.push('Enter a tolerance of zero or more.');
	} else {
		const choices = q.choices.map(choiceKey);
		if (choices.some(c => !c)) issues.push('Fill in all answers.');
		else if (new Set(choices).size !== choices.length) issues.push('Use distinct answers.');
		if (q.type === 'multiple') {
			if (!q.correct.length) issues.push('Select at least one correct answer.');
		} else if (q.correct == null) issues.push('Select the correct answer.');
	}
	return issues;
}

// Both the author preview and the server use the same arrays of form values.
// An invalid submission does not consume an attempt, even on completion-only quizzes.
function evaluate(q, values) {
	if (!values?.length || values.some(v => typeof v !== 'string' || !v.trim() || v.length > 500)) return null;
	if (q.type !== 'multiple' && values.length !== 1) return null;
	if (q.type === 'short') {
		const answer = normalize(values[0], q.caseSensitive);
		return q.correct.some(value => normalize(value, q.caseSensitive) === answer);
	}
	if (q.type === 'numeric') {
		const text = values[0].trim();
		if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return null;
		const value = Number(text);
		if (!Number.isFinite(value)) return null;
		if (q.tolerance === 0) return value === q.correct;
		const distance = Math.abs(value - q.correct);
		// Include decimal endpoints such as 1.1 at 1 ± 0.1.
		const rounding = Number.EPSILON * Math.max(Math.abs(value), Math.abs(q.correct));
		return Number.isFinite(distance) && distance - q.tolerance <= rounding;
	}
	if (values.some(v => !/^[0-5]$/.test(v) || Number(v) >= q.choices.length)) return null;
	if (q.type === 'multiple') {
		if (new Set(values).size !== values.length) return null;
		return values.length === q.correct.length && values.every(v => q.correct.includes(Number(v)));
	}
	return Number(values[0]) === q.correct;
}

export function gradeQuiz(questions, answers) {
	let hits = 0;
	for (const [i, q] of questions.entries()) {
		const result = evaluate(q, answers?.[i]);
		if (result === null) return { invalid: i };
		if (result) hits++;
	}
	return { score: Math.floor(hits * 100 / questions.length) };
}

export const feedbackOptions = {
	results: 'Show which answers were right or wrong',
	answers: 'Show the correct answers',
	explanations: 'Show question explanations'
};

// Preserve each rich answer so feedback can display the same media as the quiz.
function selectedAnswers(q, indices) {
	const choices = indices.map(i => q.choices[i]);
	return choices.every(c => typeof c === 'string') ? choices.join(', ') : choices;
}

function solution(q) {
	if (q.type === 'short') return q.correct.join(' / ');
	if (q.type === 'numeric') return String(q.correct) + (q.tolerance ? ' ± ' + q.tolerance : '');
	if (q.type === 'multiple') return selectedAnswers(q,q.correct);
	return q.choices[q.correct];
}

// Only call after a valid attempt. Construct an explicit, filtered response so
// a hidden key or explanation never travels to the learner with a quiz.
export function quizFeedback(questions, answers, settings) {
	if (!settings) return;
	const rows = [];
	questions.forEach((q,i) => {
		const row = { number:i+1, prompt:q.prompt };
		if (settings.results) {
			row.right = evaluate(q,answers[i]);
			row.response = q.choices ? selectedAnswers(q,answers[i]) : answers[i][0];
		}
		if (settings.answers) row.solution = solution(q);
		if (settings.explanations && fieldContent(q.explanation).filled) row.explanation = q.explanation;
		if (settings.results || settings.answers || row.explanation) rows.push(row);
	});
	return rows.length ? rows : undefined;
}
