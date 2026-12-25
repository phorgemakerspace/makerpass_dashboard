// The server and player use the same sequence. Browsing previous steps never
// changes the learner's next required activity.
export function courseOutline(course, progress, certificate, preview = false) {
	const { modules, quiz } = course.content;
	const certified = certificate?.validity === 'Valid';
	const reviewing = ['pending', 'returned'].includes(progress?.state);
	const finished = certified || reviewing;
	const started = finished || progress?.state === 'studying';
	const total = modules.reduce((count, m) => count + m.lessons.length, 0);
	const done = finished ? total : started ? progress.done : 0;
	const steps = [];
	function add(kind, title, available, complete = false, details = {}) {
		const step = { kind, title, position: steps.length, locked: !preview && !available, complete, ...details };
		steps.push(step);
		return step;
	}

	const overview = add('overview', 'Course overview', true);
	let index = 0;
	let required = null;
	function activity(kind, title, complete, details) {
		const step = add(kind, title, started && !required, complete, details);
		if (!complete && !required) required = step;
		return step;
	}

	const groups = modules.map((m, i) => {
		const title = m.title || 'Untitled module';
		const location = { module: i, moduleTitle: title };
		const lessons = m.lessons.map(lesson => {
			const step = activity('lesson', lesson.title || 'Untitled lesson', index < done, { ...location, index, lesson });
			index++;
			return step;
		});
		const group = { title, lessons };
		if (m.quiz) {
			const { id, questions, passing } = m.quiz;
			const result = progress?.module_results?.[id];
			group.quiz = activity('quiz', m.quiz.title || 'Module ' + (i+1) + ' quiz', finished || !!result?.complete,
				{ ...location, quizId: id, questions, passing, result, feedback: m.quiz.feedback });
		}
		group.items = group.quiz ? [...lessons, group.quiz] : lessons;
		group.done = group.items.filter(step => step.complete).length;
		return group;
	});

	const finish = [];
	if (quiz.length) finish.push(activity('quiz', 'Final quiz', finished,
		{ questions: quiz, passing: course.passing, result: progress, feedback: course.content.feedback }));
	const activities = steps.length - 1;
	const completed = steps.filter(step => step.complete).length;
	if (!preview) {
		if (course.practical) finish.push(add('review', 'Instructor review', finished, certified));
		finish.push(add('certificate', 'Certificate', certified, certified));
	}
	const current = preview || !started ? overview : required ?? steps.findLast(step => !step.locked);
	return { overview, groups, finish, steps, total, done, activities, completed, current, required, certified };
}
