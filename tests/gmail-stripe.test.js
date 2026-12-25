import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';

const dir = mkdtempSync(tmpdir() + '/makerpass-mail-');
process.env.DB_PATH = dir + '/test.db';
process.env.ORIGIN = 'https://club.example.org';
delete process.env.SMTP_URL;
const { getDb } = await import('../src/lib/database.js');
const { startGmail, finishGmail, gmailSettings, disconnectGmail, setGmailSender } = await import('../src/lib/server/gmail.js');
const { mailReady, deliver } = await import('../src/lib/server/mail.js');
const { processWelcomes } = await import('../src/lib/server/welcome.js');
const { applySubscription, syncMembers } = await import('../src/lib/server/stripe.js');
const db = getDb();
after(() => {
	db.close();
	rmSync(dir, { recursive: true, force: true });
});

test('Gmail consent is session-bound, single-use and delivers one welcome after activation', async t => {
	assert.equal(mailReady(), false);
	const credentials = new URLSearchParams({ client_id: '123-demo.apps.googleusercontent.com', client_secret: 'demo-secret' });
	const url = new URL(startGmail(credentials, 'staff'));
	const params = url.searchParams;
	assert.equal(url.origin, 'https://accounts.google.com');
	assert.equal(params.get('redirect_uri'), process.env.ORIGIN + '/gmail-callback.html');
	assert.equal(params.get('scope'), 'https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/gmail.send');
	assert.ok(!url.href.includes('demo-secret'));
	const data = new URLSearchParams({ state: params.get('state'), code: 'fake-code' });
	const messages = [];
	let exchanges = 0;
	t.mock.method(globalThis, 'fetch', async (url, options) => {
		if (url === 'https://oauth2.googleapis.com/token') {
			exchanges++;
			if (options.body.get('grant_type') === 'authorization_code') {
				const verifier = options.body.get('code_verifier');
				assert.equal(createHash('sha256').update(verifier).digest('base64url'), params.get('code_challenge'));
				return Response.json({ scope: params.get('scope'), refresh_token: 'refresh', access_token: 'first' });
			}
			assert.equal(options.body.get('refresh_token'), 'refresh');
			return Response.json({ access_token: 'fresh' });
		}
		if (url === 'https://www.googleapis.com/oauth2/v2/userinfo') {
			assert.equal(options.headers.Authorization, 'Bearer first');
			return Response.json({ verified_email: true, email: 'staff@example.org' });
		}
		assert.equal(url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
		assert.equal(options.headers.Authorization, 'Bearer fresh');
		messages.push(Buffer.from(JSON.parse(options.body).raw, 'base64url').toString());
		return Response.json({ id: 'message' });
	});
	assert.equal(await finishGmail(data, 'other'), false);
	assert.equal(await finishGmail(new URLSearchParams({ state: 'bad' }), 'staff'), false);
	assert.equal(exchanges, 0);
	assert.ok(await finishGmail(data, 'staff'));
	assert.equal(await finishGmail(data, 'staff'), false);
	assert.equal(exchanges, 1);
	assert.equal(mailReady(), true);
	assert.equal(gmailSettings().sender, 'staff@example.org');
	assert.equal(statSync(dir + '/' + readdirSync(dir).find(f => f.startsWith('.env.gmail'))).mode & 0o777, 0o600);
	assert.equal(messages.length, 0);
	const customer = { id: 'cus_1', email: 'pat@example.org' };
	for (const status of ['incomplete', 'active', 'active']) {
		applySubscription(customer, { id: 'sub_1', status }, 'Monthly', null, true);
		await processWelcomes();
		assert.equal(messages.length, status === 'active' ? 1 : 0);
	}
	assert.match(messages[0], /From: staff@example.org/);
	assert.match(messages[0], /To: pat@example.org/);
	assert.match(messages[0].replace(/=\r?\n/g, ''), /https:\/\/club.example.org\/account\/setup\/[a-f0-9]{64}/);
	await assert.rejects(deliver('bad\nemail', 'Hello', 'Body'));
	const mailbox = 'staff@example.org';
	const alias = 'director@example.org';
	assert.equal(setGmailSender('wrong@example.org', alias, 'Club'), false);
	assert.equal(setGmailSender(mailbox, alias, 'Club\r\nBcc: other@example.org'), false);
	assert.equal(setGmailSender(mailbox, alias + ',other@example.org', 'Club'), false);
	assert.equal(setGmailSender(mailbox, alias, 'Club'), true);
	assert.equal(gmailSettings().mailbox, mailbox);
	assert.equal(gmailSettings().sender, alias);
	await deliver(gmailSettings().mailbox, 'Delivery test', 'Test');
	assert.match(messages[1], /From: Club <director@example.org>/);
	assert.match(messages[1], /Reply-To: Club <director@example.org>/);
	assert.match(messages[1], /To: staff@example.org/);
	assert.equal(setGmailSender(mailbox, '', ''), true);
	assert.equal(gmailSettings().sender, mailbox);
	disconnectGmail();
	assert.equal(mailReady(), false);
});

test('preview is read-only, predicts duplicates and keeps linked cancellations in active-only sync', async () => {
	applySubscription({ id: 'cus_linked', email: 'linked@example.org' }, { id: 'sub_linked', status: 'active' }, 'Monthly');
	const counts = () => db.prepare('SELECT (SELECT COUNT(*) FROM member_onboarding) AS onboarded, (SELECT COUNT(*) FROM welcomes) AS welcomes').get();
	const original = counts();
	const sub = (id, email, status) => ({ id: 'sub_' + id, customer: { id, email }, status, items: { data: [] } });
	const stripe = { subscriptions: { list: () => [
		sub('cus_linked', 'linked@example.org', 'canceled'),
		sub('cus_2', 'Test@example.org', 'trialing'),
		sub('cus_3', 'test@example.org', 'active'),
		sub('cus_4', 'inactive@example.org', 'paused')
	] } };
	const before = db.prepare('SELECT total_changes() AS n').get();
	const preview = await syncMembers(stripe, { preview: true, activeOnly: true });
	assert.equal(preview.updated, 1);
	assert.equal(preview.created, 1);
	assert.equal(preview.excluded, 1);
	assert.equal(preview.conflicts, 1);
	const all = await syncMembers(stripe, { preview: true });
	assert.equal(all.created, 2);
	assert.equal(all.inactive, 1);
	assert.deepEqual(db.prepare('SELECT total_changes() AS n').get(), before);
	assert.deepEqual(await syncMembers(stripe, { activeOnly: true }), preview);
	assert.equal(db.prepare("SELECT subscription_status FROM users WHERE customer_id='cus_linked'").get().subscription_status, 'canceled');
	assert.deepEqual(counts(), original);
});
