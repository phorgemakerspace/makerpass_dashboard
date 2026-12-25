import { chunkSize, uploads } from './course-content.js';

export async function uploadCourseFile(kind, file, sendPart, progress) {
	const { extensions, mib } = uploads[kind];
	if (!extensions.includes(file.name.split('.').pop().toLowerCase()))
		throw new Error('Choose a ' + extensions.join(', ').toUpperCase() + ' file.');
	if (!file.size || file.size > mib * 1024 * 1024)
		throw new Error('Choose a nonempty file up to ' + mib + ' MiB.');

	let id;
	for (let offset = 0; offset < file.size; offset += chunkSize) {
		const end = Math.min(file.size, offset + chunkSize);
		const form = new FormData();
		form.set('name', file.name);
		form.set('kind', kind);
		form.set('size', String(file.size));
		form.set('offset', String(offset));
		if (id) form.set('file', id);
		form.set('part', file.slice(offset, end));
		const result = await sendPart(form);
		if (result.type !== 'success' || !result.data?.file || result.data.received !== end)
			throw new Error(result.data?.error || 'Upload failed. Check your sign-in and try again.');
		id = result.data.file;
		progress(Math.floor(100 * end / file.size));
	}
	return id;
}
