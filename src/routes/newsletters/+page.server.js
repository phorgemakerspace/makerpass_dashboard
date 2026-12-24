import { fail, redirect } from '@sveltejs/kit';
import { getDb } from '$lib/database.js';
import { mailReady, previewKey, queueCampaign, setConsent } from '$lib/server/mail.js';

export function load({ url }) {
	const db = getDb();
	const campaigns = db.prepare(`SELECT n.*, COUNT(d.id) AS total,
		COUNT(*) FILTER (WHERE d.status='sent') AS sent,
		COUNT(*) FILTER (WHERE d.status='skipped') AS skipped,
		COUNT(*) FILTER (WHERE d.status='failed') AS failed
		FROM newsletters n LEFT JOIN deliveries d ON d.campaign_id=n.id
		GROUP BY n.id ORDER BY n.id DESC`).all();
	const selected = Number(url.searchParams.get('draft'));
	const draft = campaigns.find(c => c.id === selected);
	const recipients = db.prepare('SELECT email,token FROM subscriptions WHERE enabled=1 ORDER BY email').all();
	return {
		selected, campaigns, recipients, origin: url.origin, subscribers: recipients.length,
		key: draft && previewKey(draft, recipients),
		mail: mailReady()
	};
}

export const actions = {
	consent: async ({ request }) => {
		const data = await request.formData();
		const email = String(data.get('email') || '').trim().toLowerCase();
		const enabled = data.get('choice') === 'subscribe';
		if (!/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(email) || (enabled && !data.get('confirmed')))
			return fail(400, { error: 'Provide a valid email and confirm permission before subscribing.' });
		setConsent(email, enabled, 'staff recorded request');
		return { message: enabled ? 'Subscription recorded.' : 'Unsubscribed.' };
	},
	save: async ({ request }) => {
		const data = await request.formData();
		const subject = String(data.get('subject') || '').trim();
		const body = String(data.get('body') || '').trim();
		if (!subject || /[\r\n]/.test(subject) || !body || subject.length > 160 || body.length > 50000) return fail(400, { error: 'Check subject and message.' });
		const id = Number(data.get('id'));
		const result = id ? getDb().prepare('UPDATE newsletters SET subject=?,body=? WHERE id=? AND sent_at IS NULL').run(subject,body,id)
			: getDb().prepare('INSERT INTO newsletters(subject,body) VALUES(?,?)').run(subject, body);
		if (!result.changes) return fail(409, { error: 'Draft unavailable.' });
		redirect(303, '/newsletters?draft=' + (id || result.lastInsertRowid));
	},
	send: async ({ request }) => {
		const data = await request.formData();
		if (!mailReady() || data.get('confirm') !== 'yes') return fail(400, { error: 'Confirm delivery and check mail settings.' });
		const count = queueCampaign(Number(data.get('id')), data.get('key'));
		if (count === null) return fail(409, { error: 'Campaign unavailable or changed. Refresh and review the latest draft and audience.' });
		return { message: 'Queued for ' + count + ' subscribers.' };
	}
};
