import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';

process.env.DB_PATH = ':memory:';
const { adminDb, settingsDb, getDb } = await import('../src/lib/database.js');
const { branding, defaultColors, saveBranding } = await import('../src/lib/server/branding.js');

const db = getDb();
await adminDb.createInitialAdmin('tester', 'a-test-password');
beforeEach(() => {
	db.exec('DELETE FROM settings');
	adminDb.updateThemeColors(adminDb.getAdmin().id, defaultColors);
});

function form(logo, colors = {}) {
	const data = new FormData();
	for (const [key, value] of Object.entries({ ...defaultColors, ...colors })) data.set(key, value);
	if (logo) data.set('logo', new File([logo], 'logo.png', { type: 'image/png' }));
	return data;
}

test('member branding shares only colors and a versioned image URL', async () => {
	const input = sharp({ create: { width: 1920, height: 640, channels: 4, background: '#7357c680' } });
	const colors = { ...defaultColors, navigation_color: '#334455', logo_color: '#aabbcc' };
	assert.equal(await saveBranding(form(await input.png().withMetadata().toBuffer(), colors)), null);
	const { memberLogo } = branding(true);
	assert.match(memberLogo, /^\/member-logo\?v=.+/);
	assert.deepEqual(branding(true), { colors, memberLogo });
	assert.deepEqual(branding(false), { colors, memberLogo: null });
	const stored = await sharp(settingsDb.get('member_logo')).metadata();
	assert.equal(stored.format, 'webp');
	assert.equal(stored.hasAlpha, true);
	assert.equal(stored.exif, undefined);
	assert.equal(stored.height, 144);
	assert.equal(stored.width, 432);

	assert.equal(await saveBranding(form(null)), null);
	assert.deepEqual(branding(true), { colors: defaultColors, memberLogo });
	for (const format of ['jpeg', 'webp']) {
		const previous = branding(true).memberLogo;
		assert.equal(await saveBranding(form(await input.toFormat(format).toBuffer())), null);
		assert.notEqual(branding(true).memberLogo, previous);
	}
	const remove = form(null, colors);
	remove.set('remove_logo', 'yes');
	assert.equal(await saveBranding(remove), null);
	assert.deepEqual(branding(true), { colors, memberLogo: null });
	assert.equal(settingsDb.get('member_logo'), null);
});

test('bad colors and invalid logo uploads leave saved branding unchanged', async () => {
	const logo = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#000' } }).png().toBuffer();
	await saveBranding(form(logo));
	const previous = branding(true);
	for (const invalid of [Buffer.from('<svg/>'), logo.subarray(0, 12), Buffer.alloc(2097153)]) {
		assert.ok(await saveBranding(form(invalid, { primary_color: '#112233' })));
	}
	assert.ok(await saveBranding(form(logo, { logo_color: 'red' })));
	assert.deepEqual(branding(true), previous);
});
