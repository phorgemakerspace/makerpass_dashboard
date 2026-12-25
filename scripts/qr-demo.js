// Local-only ESP32 stand-ins. Start after building the app. Never use a real database.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import WebSocket from 'ws';
import QRCode from 'qrcode';
import { DateTime } from 'luxon';

const host = '127.0.0.1';
const port = Number(process.env.QR_DEMO_PORT || 3210);
const address = host + ':' + port;
const origin = 'http://' + address;
process.env.ORIGIN = origin;
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(),'makerpass-qr-')), 'practice.db');
for (const key of ['SMTP_URL','MAIL_FROM','MEMBERSHIP_PRICE_ID','DIRECTOR_TOKEN','NOTIFICATION_EMAILS_TOKEN','SCANNER_TOKEN']) delete process.env[key];

const { adminDb, resourceDb, permissionDb, sessionDb, getDb } = await import('../src/lib/database.js');
const { saveEvent, changeStatus, reserveSeat } = await import('../src/lib/server/events.js');
const { applySubscription } = await import('../src/lib/server/stripe.js');
const { preview, welcomeWithSetup } = await import('../src/lib/server/welcome.js');
const { onboardingPolicy, savePolicy } = await import('../src/lib/server/onboarding.js');
const { publish } = await import('../src/lib/server/waivers.js');
const { saveMember } = await import('../src/lib/server/members.js');
const { activate, setupLink } = await import('../src/lib/server/accounts.js');
const { configureTraining } = await import('../src/lib/server/training.js');
const { pairController } = await import('../src/lib/server/qr-access.js');
const { initControllers } = await import('../src/lib/websocket.js');
const { handler } = await import('../build/handler.js');

const email = 'sam@example.org';
const password = randomBytes(9).toString('hex');
const adminUsername = 'local-demo';
const adminPassword = randomBytes(9).toString('hex');
await adminDb.createInitialAdmin(adminUsername,adminPassword);
const {id} = saveMember(new URLSearchParams({name:'Sam Lee',email}));
await activate(setupLink(id,origin).split('/').at(-1),password);

const screens = [
	{name:'Workshop entrance',type:'door'},
	{name:'Practice mill',type:'machine'},
	{name:'Training lathe',type:'machine',course:'getting-started-v1'},
	{name:'Side entrance',type:'door',static_access:true},
	{name:'Practice drill press',type:'machine',static_access:true,manual_usage:true},
	{name:'Job log only',type:'machine',manual_usage:true}
];
const server = createServer((req,res) => {
	if (req.headers.host !== address) return res.writeHead(403).end();
	// Exercise local membership reconciliation and account setup without Stripe or SMTP.
	if (req.url === '/demo/signup') {
		res.setHeader('Cache-Control','no-store');
		const session = req.headers.cookie?.match(/(?:^|;\s*)session=([^;]+)/)?.[1];
		if (req.method !== 'POST' || req.headers.origin !== origin || !sessionDb.isValid(session))
			return res.writeHead(403).end('Sign in to the employee dashboard first.');
		const db = getDb();
		if (!onboardingPolicy().door_id || !db.prepare('SELECT 1 FROM waivers WHERE required=1 AND retired_at IS NULL').get())
			return res.writeHead(409).end('In Settings, publish a required waiver and select a front door and safety course under Onboarding.');
		const token = randomBytes(5).toString('hex');
		const customer = {id:'cus_demo_'+token,email:'demo-'+token+'@example.org',name:'Demo member '+token.slice(0,4)};
		applySubscription(customer,{id:'sub_demo_'+token,status:'active'},'Simulated membership',null,true);
		const member = db.prepare('SELECT id,name,email FROM users WHERE customer_id=?').get(customer.id);
		const message = preview(member,origin);
		const setup = welcomeWithSetup(member.id,message.body,origin);
		res.setHeader('Content-Type','application/json');
		return res.end(JSON.stringify({email:member.email,subject:message.subject,...setup}));
	}
	if (req.url !== '/demo' && req.url !== '/demo/screens') return handler(req,res);
	res.setHeader('Cache-Control','no-store');
	res.setHeader('X-Frame-Options','DENY');
	if (req.url === '/demo/screens') {
		res.setHeader('Content-Type','application/json');
		return res.end(JSON.stringify(screens));
	}
	res.setHeader('Content-Type','text/html; charset=utf-8');
	res.end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
	<title>MakerPass · Controller simulator</title><style>
	body{background:#f7f8fa;color:#17202d;font:16px/1.5 system-ui;margin:0}
	header{background:#2d2d2d;color:white;padding:18px;font-weight:700}
	main{max-width:940px;margin:auto;padding:24px}h1{letter-spacing:-.04em}h2{font-size:19px}
	article{background:white;border:1px solid #ddd;border-radius:14px;padding:20px;flex:1;min-width:225px;text-align:center}
	section{display:flex;flex-wrap:wrap;gap:18px;margin-top:24px}img{max-width:220px;width:100%;margin:auto}
	button{background:#c3491c;border:0;color:white;font:inherit;font-weight:600;border-radius:9px;padding:10px 18px;cursor:pointer}
	a{font-weight:600;color:#993a10}small{color:#4b5563}code{user-select:all;overflow-wrap:anywhere}
	[hidden]{display:none!important}</style><header>MakerPass &nbsp; / &nbsp; Local simulator</header>
	<main><h1>Test QR access</h1>
	<form method="post" action="/account?/login" target="_blank">
		<input type="hidden" name="email" value="${email}">
		<input type="hidden" name="password" value="${password}">
		<button>Sign in as Sam Lee</button>
	</form>
	<details><summary>Manual sign-in details</summary><a href="/account" target="_blank">Sign in</a> with
	<code>${email}</code> and password <code>${password}</code>.</details>
	<p><a href="/login" target="_blank">Employee dashboard</a> · The local demo terminal shows the administrator login.</p>
	<p><a href="/community" target="_blank">Browse events</a> · <a href="/community/tickets" target="_blank">My tickets</a></p>
	<p>Sign in as Sam, then click a QR code. Rotating displays activate automatically. Printed labels wait for a tap or a job report. The training lathe requires a demo course.</p>
	<small>Local simulation only. The codes point to this computer. No hardware is connected.</small>
	<section>${screens.map(s=>'<article><h2>'+s.name+'</h2><a target="_blank" hidden><img alt="Simulated QR display"><br>Open phone page</a><p>Connecting…</p></article>').join('')}</section>
	<h2>Try member onboarding</h2>
	<p>Sign in to the <a href="/settings?tab=waivers" target="_blank">employee dashboard</a> and choose <strong>Require for access</strong> on the practice waiver. This applies to Sam too. The simulator has a sample course and front door selected in Onboarding. Create a practice member here to see their welcome message. No payment or email is sent.</p>
	<button id="signup">Simulate Stripe signup</button>
	<p role="status" id="result" style="white-space:pre-wrap;overflow-wrap:anywhere"></p>
	<a id="setup" target="_blank" hidden>Create member password</a>
	</main><script>
	const signup=document.querySelector('#signup'), result=document.querySelector('#result'), setup=document.querySelector('#setup');
	signup.onclick=async()=>{
		signup.disabled=true;
		setup.hidden=true;
		try {
			const response=await fetch('/demo/signup',{method:'POST'});
			if(!response.ok){result.textContent=await response.text();return}
			const message=await response.json();
			result.textContent=[message.email,message.subject,message.body].join('\\n\\n');
			setup.href=message.link;
			setup.hidden=false;
		} catch {result.textContent='Could not load the welcome. Check Members before trying again.'}
		finally {signup.disabled=false}
	};
	async function update(){
		try {
			const response=await fetch('/demo/screens',{signal:AbortSignal.timeout(5000)});
			if (!response.ok) throw new Error('Simulator unavailable');
			const screens=await response.json();
			document.querySelectorAll('article').forEach((card,i)=>{
				const s=screens[i], link=card.querySelector('a'), image=card.querySelector('img');
				const seconds=Math.ceil((s.expires-Date.now())/1000);
				link.hidden=!(s.url && (s.printed || seconds>0));
				if(!link.hidden && link.href!==s.url){link.href=s.url;image.src=s.image}
				card.querySelector('p').textContent=s.printed ? 'Static QR · '+s.status : link.hidden ? s.status || 'Refreshing…' : 'Refreshes in '+seconds+'s';
			});
		} catch {
			document.querySelectorAll('article').forEach(card=>{
				card.querySelector('a').hidden=true;
				card.querySelector('p').textContent='Waiting for demo server…';
			});
		} finally {setTimeout(update,500)}
	}
	update();
	</script></html>`);
});
initControllers(server);
server.listen(port,host);
await once(server,'listening');

for (const screen of screens) {
	const r = resourceDb.create({...screen,qr_access:true,category:'Other'});
	if (screen.static_access || screen.manual_usage) {
		screen.printed = true;
		screen.url = origin+'/use/'+r.resourceId;
		screen.image = await QRCode.toDataURL(screen.url,{width:300,margin:4});
		screen.status = 'Log job time';
		if (!screen.static_access) continue;
	}
	permissionDb.grant(id,r.lastInsertRowid);
	if (screen.course) configureTraining(r.resourceId,new URLSearchParams({operation:'add',course:screen.course}));
	// Pair once and keep the credential out of the public screen data.
	const key = pairController(r.resourceId);
	connectDisplay(screen,r.resourceId,key);
}

// These fixtures exist only in the simulator. The optional waiver lets staff
// test the original displays before enabling the onboarding requirement.
const course = 'demo-orientation';
getDb().prepare(`INSERT INTO courses(course,title,summary,status,content)
	VALUES(?,'Workshop safety · demo','Practice the onboarding steps. This example is not safety instruction.','published',?)`)
	.run(course,JSON.stringify({
		modules:[{title:'Using the simulator',lessons:[{title:'Your first visit',media:'link',url:'',
			body:'Complete the demo course and sign the practice waiver in My account. Scan the workshop entrance once your account is ready. Machine permissions are separate.'}]}],
		quiz:[{prompt:'Which display should you scan for entry?',choices:['Workshop entrance','Practice mill'],correct:0}]
	}));
publish(new URLSearchParams({title:'Practice waiver',body:'This document is for testing the signature flow in the local simulator only.'}));
savePolicy(new URLSearchParams({door:resourceDb.getAllByType('door').find(r=>!r.static_access).id,course}));

// A booked seat and open dates for exercising the member calendar.
const today = DateTime.now().setZone(adminDb.getTimezone()).startOf('day');
for (const [days,kind,title,location,description] of [
	[2,'Workshop','Build a wooden planter','Wood shop','Cut, assemble and finish a small planter. Materials are included.'],
	[5,'Class','Intro to 3D printing','Fabrication lab','Prepare a model for printing and take home your first print.'],
	[9,'Event','Maker show and tell','Community room','Bring a project to share or come see what other members are making.']
]) {
	const start = today.plus({ days }).set({ hour: 18 });
	const event = saveEvent(new URLSearchParams({
		kind, title, location, description, capacity: '12',
		start: start.toFormat("yyyy-MM-dd'T'HH:mm"), end: start.plus({ minutes: 90 }).toFormat("yyyy-MM-dd'T'HH:mm")
	}));
	changeStatus(event, 'published');
	if (kind === 'Workshop') reserveSeat(event, { memberId: id });
}

const seenCommands = new Map();
function connectDisplay(screen,resourceId,key,retryMs=500) {
	const socket = new WebSocket('ws://'+address+'/ws',{handshakeTimeout:5000});
	const send = data => socket.send(JSON.stringify(data));
	const clear = status => Object.assign(screen,screen.printed ? {status} : {url:null,image:null,expires:0,status});
	socket.on('open',() => send({type:'qr_auth',resource_id:resourceId,controller_key:key}));
	socket.on('error',error => console.warn(screen.name, error.message));
	socket.on('close',() => {
		clear('Reconnecting…');
		setTimeout(() => connectDisplay(screen,resourceId,key,Math.min(10000,retryMs*2)),retryMs);
	});
	socket.on('message',async raw => {
		const msg = JSON.parse(raw);
		if (msg.type === 'qr_ready') {
			retryMs=500;
		} else if (msg.type === 'qr_static') {
			clear(screen.type === 'door' ? 'Tap to unlock' : 'Session or job log');
		} else if (msg.type === 'qr_code') {
			clear('Refreshing…');
			try {
				const image = await QRCode.toDataURL(msg.url,{width:300,margin:4});
				if (socket.readyState === WebSocket.OPEN && Date.now()<msg.expires_at)
					Object.assign(screen,{url:msg.url,expires:msg.expires_at,image,status:null});
			} catch (error) {
				console.warn(screen.name,error.message);
				socket.terminate();
			}
		} else if (msg.type === 'qr_command') {
			clear('Processing…');
			const now = Date.now();
			for (const [id,expiry] of seenCommands) if (expiry <= now) seenCommands.delete(id);
			const ok = !!msg.command_id && !seenCommands.has(msg.command_id) && now < msg.expires_at && msg.expires_at <= now+5000;
			if (ok) seenCommands.set(msg.command_id,now+45000);
			send({type:'qr_result',command_id:msg.command_id,ok});
		} else if (msg.type === 'qr_active') {
			clear('Session active · End from My account');
		} else if (msg.type === 'qr_disabled') {
			clear('Disabled');
		} else if (msg.type === 'auth_error' || msg.type === 'error') {
			console.warn(screen.name,msg.message);
			socket.terminate();
		}
	});
}
console.log('Test QR access at '+origin+'/demo');
if (process.stdout.isTTY) {
	console.log('Employee dashboard: '+origin+'/login');
	console.log('Temporary demo username: '+adminUsername+'  Password: '+adminPassword);
}
