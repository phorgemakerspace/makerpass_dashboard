// Local-only ESP32 stand-ins. Start after building the app. Never use a real database.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import WebSocket from 'ws';
import QRCode from 'qrcode';

const host = '127.0.0.1';
const port = 3210;
const address = host + ':' + port;
const origin = 'http://' + address;
process.env.ORIGIN = origin;
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(),'makerpass-qr-')), 'practice.db');
for (const key of ['SMTP_URL','MAIL_FROM','MEMBERSHIP_PRICE_ID','DIRECTOR_TOKEN','SCANNER_TOKEN']) delete process.env[key];

const { adminDb, resourceDb, permissionDb } = await import('../src/lib/database.js');
const { saveMember } = await import('../src/lib/server/members.js');
const { activate, setupLink } = await import('../src/lib/server/accounts.js');
const { pairController } = await import('../src/lib/server/qr-access.js');
const { rfidWebSocket } = await import('../src/lib/websocket.js');
const { handler } = await import('../build/handler.js');

const email = 'sam@example.org';
const password = randomBytes(9).toString('hex');
await adminDb.createInitialAdmin('local-demo',randomBytes(32).toString('hex'));
const {id} = saveMember(new URLSearchParams({name:'Sam Lee',email}));
await activate(setupLink(id,origin).split('/').at(-1),password);

const screens = [{name:'Workshop entrance',type:'door'},{name:'Practice mill',type:'machine'}];
const server = createServer((req,res) => {
	if (req.headers.host !== address) return res.writeHead(403).end();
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
	main{max-width:780px;margin:auto;padding:24px}h1{letter-spacing:-.04em}h2{font-size:19px}
	article{background:white;border:1px solid #ddd;border-radius:14px;padding:20px;flex:1;min-width:225px;text-align:center}
	section{display:flex;flex-wrap:wrap;gap:18px;margin-top:24px}img{max-width:220px;width:100%;margin:auto}
	a{font-weight:600;color:#993a10}small{color:#4b5563}code{user-select:all;overflow-wrap:anywhere}
	[hidden]{display:none!important}</style><header>MakerPass &nbsp; / &nbsp; Local simulator</header>
	<main><h1>Test a rotating display</h1><p>First <a href="/account" target="_blank">sign in as Sam</a> with
	<code>${email}</code> and password <code>${password}</code>.</p>
	<p>Then click a display to simulate scanning with a phone. Try opening the same link twice.</p>
	<small>Local simulation only. The codes point to this computer. No hardware is connected.</small>
	<section>${screens.map(s=>'<article><h2>'+s.name+'</h2><a target="_blank" hidden><img alt="Simulated QR display"><br>Open phone page</a><p>Connecting…</p></article>').join('')}</section>
	</main><script>
	async function update(){
		try {
			const screens=await (await fetch('/demo/screens')).json();
			document.querySelectorAll('article').forEach((card,i)=>{
				const s=screens[i], link=card.querySelector('a'), image=card.querySelector('img');
				const seconds=Math.ceil((s.expires-Date.now())/1000);
				link.hidden=!(s.url && seconds>0);
				if(!link.hidden && link.href!==s.url){link.href=s.url;image.src=s.image}
				card.querySelector('p').textContent=link.hidden ? s.status || 'Refreshing…' : 'Refreshes in '+seconds+'s';
			});
		} finally {setTimeout(update,500)}
	}
	update();
	</script></html>`);
});
rfidWebSocket.init(server);
server.listen(port,host);
await once(server,'listening');

for (const screen of screens) {
	const r = resourceDb.create({...screen,qr_access:true,category:'Other'});
	permissionDb.grant(id,r.lastInsertRowid);
	const socket = new WebSocket('ws://'+address+'/ws');
	const send = data => socket.send(JSON.stringify(data));
	socket.on('open',() => send({type:'qr_auth',resource_id:r.resourceId,controller_key:pairController(r.resourceId)}));
	socket.on('message',async raw => {
		const msg = JSON.parse(raw);
		if (msg.type === 'qr_code') {
			const image = await QRCode.toDataURL(msg.url,{width:300,margin:4});
			Object.assign(screen,{url:msg.url,expires:msg.expires_at,image,status:null});
		} else if (msg.type === 'qr_command') {
			screen.url=null;
			if (Date.now()<msg.expires_at) send({type:'qr_result',command_id:msg.command_id,ok:true});
		} else if (msg.type === 'qr_active') {
			screen.url=null;
			screen.status='Session active · End from My account';
		}
	});
	socket.on('close',()=>Object.assign(screen,{url:null,status:'Disconnected'}));
}
console.log('Test QR access at '+origin+'/demo');
