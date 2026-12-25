import { gmailSettings, sendGmail } from './gmail.js';
import nodemailer from 'nodemailer';
import { adminDb } from '../database.js';
import { formatDateTimeShort } from '../utils/datetime.js';

export function mailReady() {
	return Boolean(process.env.ORIGIN && (gmailSettings().sender || (process.env.SMTP_URL && process.env.MAIL_FROM)));
}

let transport;
export async function deliver(email, subject, text) {
	if (!mailReady()) throw new Error('Mail delivery is not configured.');
	if (!/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(email) || /[\r\n]/.test(subject)) throw new Error('Invalid mail fields.');
	const message = {
		to: { address: email, name: '' }, subject, text,
		disableFileAccess: true, disableUrlAccess: true
	};
	if (gmailSettings().sender) return sendGmail(message);
	transport ??= nodemailer.createTransport(process.env.SMTP_URL);
	return transport.sendMail({ ...message, from: process.env.MAIL_FROM });
}

export async function sendTicket(ticket, event) {
	const when = formatDateTimeShort(event.starts_at, adminDb.getTimezone());
	return deliver(ticket.email, 'Your MakerPass ticket', [
		event.title, when + ' ' + adminDb.getTimezone(), event.location, '',
		'Open your pass and show the QR code at check-in.', process.env.ORIGIN + '/pass/' + ticket.code
	].join('\n'));
}
