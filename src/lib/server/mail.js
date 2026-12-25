import nodemailer from 'nodemailer';
import { adminDb } from '../database.js';
import { formatDateTimeShort } from '../utils/datetime.js';

export function mailReady() {
	return Boolean(process.env.SMTP_URL && process.env.MAIL_FROM && process.env.ORIGIN);
}

let transport;
export async function deliver(email, subject, text) {
	if (!mailReady()) throw new Error('Mail delivery is not configured.');
	if (!/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(email) || /[\r\n]/.test(subject)) throw new Error('Invalid mail fields.');
	transport ??= nodemailer.createTransport(process.env.SMTP_URL);
	return transport.sendMail({
		from: process.env.MAIL_FROM, to: { address: email, name: '' }, subject, text,
		disableFileAccess: true, disableUrlAccess: true
	});
}

export async function sendTicket(ticket, event) {
	const when = formatDateTimeShort(event.starts_at, adminDb.getTimezone());
	return deliver(ticket.email, 'Your MakerPass ticket', [
		event.title, when + ' ' + adminDb.getTimezone(), event.location, '',
		'Open your pass and show the QR code at check-in.', process.env.ORIGIN + '/pass/' + ticket.code
	].join('\n'));
}
