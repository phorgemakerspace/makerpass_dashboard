import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

test('MCP lists opt-ins with separate credentials and requires fresh consent across pages', async t => {
	const dir = mkdtempSync(join(tmpdir(), 'makerpass-mcp-'));
	process.env.DB_PATH = join(dir, 'test.db');
	delete process.env.SMTP_URL;
	const reports = process.env.DIRECTOR_TOKEN = randomBytes(32).toString('hex');
	const recipients = process.env.NOTIFICATION_EMAILS_TOKEN = randomBytes(32).toString('hex');
	const server = createServer();
	t.after(() => {
		server.close();
		rmSync(dir, { recursive: true, force: true });
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const origin = process.env.ORIGIN = 'http://127.0.0.1:' + server.address().port;
	const { setConsent } = await import('../../src/lib/server/notifications.js');
	const { handler } = await import('../../build/handler.js');
	server.on('request', handler);
	for (let i = 0; i < 201; i++) setConsent('guest' + i + '@example.org', true, 'verified account');
	setConsent('excluded@example.org', false, 'verified account');

	const path = origin + '/api/director?topic=notification_emails';
	for (const token of ['', reports]) {
		const response = await fetch(path, { headers: { Authorization: 'Bearer ' + token } });
		assert.equal(response.status, 401);
	}
	const connect = async env => {
		const client = new Client({ name: 'makerpass-test', version: '1.0.0' });
		await client.connect(new StdioClientTransport({
			command: process.execPath, args: [join(import.meta.dirname, '../server.js')],
			env: { MAKERPASS_URL: origin, ...env }
		}));
		t.after(() => client.close());
		return client;
	};
	const basic = await connect({ DIRECTOR_TOKEN: reports });
	const name = 'makerpass_notification_emails';
	assert.ok(!(await basic.listTools()).tools.some(tool => tool.name === name));
	const summary = await basic.callTool({ name: 'makerpass_members', arguments: {} });
	assert.equal(JSON.parse(summary.content[0].text).notificationRecipients, 201);
	assert.doesNotMatch(summary.content[0].text, /@/);

	const client = await connect({ NOTIFICATION_EMAILS_TOKEN: recipients });
	assert.deepEqual((await client.listTools()).tools.map(tool => tool.name), [name]);
	const read = (args = {}) => client.callTool({ name, arguments: args });
	const first = JSON.parse((await read()).content[0].text);
	assert.equal(first.emails.length, 200);
	assert.equal(first.total, 201);
	const page = { cursor: first.nextCursor };
	const last = JSON.parse((await read(page)).content[0].text);
	assert.equal(last.nextCursor, null);
	assert.equal(last.emails.length, 1);
	assert.ok(![...first.emails, ...last.emails].includes('excluded@example.org'));
	setConsent(first.emails[0], false, 'unsubscribe link');
	const stale = await read(page);
	assert.equal(stale.isError, true);
	assert.match(stale.content[0].text, /Discard earlier pages/);
	const fresh = JSON.parse((await read()).content[0].text);
	assert.equal(fresh.total, 200);
	assert.ok(!fresh.emails.includes(first.emails[0]));
});
