import { randomUUID } from 'node:crypto';
import { adminDb, getDb, settingsDb } from '../database.js';

export const defaultColors = {
	primary_color: '#d25a2c',
	navigation_color: '#2d2d2d',
	link_color: '#ffffff',
	logo_color: '#d25a2c',
	logo_font_color: '#ffffff'
};

const colorKeys = Object.keys(defaultColors);
const validColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

export function branding(includeLogo) {
	const admin = adminDb.getAdmin();
	const version = includeLogo && settingsDb.get('member_logo_version');
	return {
		colors: Object.fromEntries(colorKeys.map(key => [key, validColor(admin?.[key]) ? admin[key] : defaultColors[key]])),
		memberLogo: version ? '/member-logo?v=' + version : null
	};
}

export async function saveBranding(form) {
	const colors = Object.fromEntries(colorKeys.map(key => [key, form.get(key)]));
	if (!Object.values(colors).every(validColor)) return 'Enter a six-digit hex value for each color.';
	const file = form.get('logo');
	let logo;
	if (file?.size) {
		if (file.size > 2 * 1024 * 1024) return 'Choose a logo up to 2 MB.';
		const input = Buffer.from(await file.arrayBuffer());
		// Reject vector documents before decoding. Store only resized pixels, without source metadata.
		const signature = input.subarray(0, 12).toString('hex');
		const invalid = 'Choose a valid PNG, JPEG or WebP image up to 16 megapixels.';
		if (!/^(89504e470d0a1a0a|ffd8ff|52494646.{8}57454250)/.test(signature)) return invalid;
		const { default: sharp } = await import('sharp');
		try {
			logo = await sharp(input, { limitInputPixels: 16000000 })
				.autoOrient().resize(720, 144, { fit: 'inside', withoutEnlargement: true })
				.webp({ lossless: true }).toBuffer();
		} catch {
			return invalid;
		}
	}
	getDb().transaction(() => {
		adminDb.updateThemeColors(adminDb.getAdmin().id, colors);
		if (logo) {
			settingsDb.set('member_logo', logo);
			settingsDb.set('member_logo_version', randomUUID());
		} else if (form.get('remove_logo') === 'yes') {
			settingsDb.delete('member_logo');
			settingsDb.delete('member_logo_version');
		}
	})();
	return null;
}
