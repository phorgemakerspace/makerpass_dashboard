import { error } from '@sveltejs/kit';
import { getDb } from '$lib/database.js';

export function GET({ params }) {
	const row = getDb().prepare('SELECT content,file_type FROM waiver_records WHERE member_id=? AND id=?')
		.get(Number(params.id),Number(params.record));
	if (!row?.content) error(404,'Document unavailable');
	return new Response(row.content, { headers: {
		'content-disposition': 'attachment; filename="waiver-' + Number(params.record) + '.' + row.file_type + '"',
		'content-type': 'application/octet-stream', 'x-content-type-options': 'nosniff',
		'content-security-policy': "default-src 'none'; sandbox"
	} });
}
