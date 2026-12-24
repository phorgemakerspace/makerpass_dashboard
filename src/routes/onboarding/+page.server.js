import { getDb } from '$lib/database.js';
import { action } from '$lib/server/community.js';
import { EventProblem } from '$lib/server/events.js';
import { published, publish } from '$lib/server/waivers.js';
import { template, saveWelcome, preview } from '$lib/server/welcome.js';
import { mailReady } from '$lib/server/mail.js';

export function load({ url }) {
	return {
		waivers: published(), template: template(), mail: mailReady(),
		sample: preview({ name: 'Alex' },url.origin),
		pending: getDb().prepare(`SELECT waiver_id, COUNT(*) n FROM pending_waivers p JOIN users u ON u.id=p.member_id
			WHERE u.archived_at IS NULL GROUP BY waiver_id`).all()
	};
}

export const actions = {
	publish: ({ request }) => action(async () => {
		publish(await request.formData());
		return { message: 'Waiver published. Members can sign it from My account.' };
	}),
	policy: ({ request }) => action(async () => {
		const data = await request.formData();
		const policy = data.get('policy');
		if (!['required','optional','retire'].includes(policy)) throw new EventProblem('Select a policy.');
		const result = getDb().prepare(`UPDATE waivers SET required=?,retired_at=CASE WHEN ? THEN CURRENT_TIMESTAMP END
			WHERE id=? AND retired_at IS NULL`).run(Number(policy==='required'),Number(policy==='retire'),Number(data.get('id')));
		if (!result.changes) throw new EventProblem('Waiver unavailable.');
		return { message: 'Waiver policy updated.' };
	}),
	welcome: ({ request }) => action(async () => {
		saveWelcome(await request.formData());
		return { message: 'Welcome template saved.' };
	})
};
