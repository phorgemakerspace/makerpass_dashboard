// Local sandbox only. Sessions, learner records and uploads belong to a new
// temporary database. No demo routes are installed in the dashboard itself.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { pageDocument } from '../src/lib/lesson-page.js';

const host = '127.0.0.1';
const port = Number(process.env.LEARNING_DEMO_PORT || 3826);
const address = host + ':' + port;
const origin = 'http://' + address;
process.env.ORIGIN = origin;
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(),'makerpass-learning-')), 'demo.db');
for (const key of Object.keys(process.env)) {
	if (key.startsWith('STRIPE_') || ['SMTP_URL','MAIL_FROM','MEMBERSHIP_PRICE_ID','DIRECTOR_TOKEN',
		'NOTIFICATION_EMAILS_TOKEN','SCANNER_TOKEN','LMS_UPLOAD_DIR'].includes(key)) delete process.env[key];
}

const { adminDb, sessionDb } = await import('../src/lib/database.js');
const { saveMember } = await import('../src/lib/server/members.js');
const { startSession } = await import('../src/lib/server/portal.js');
const { uploadPart } = await import('../src/lib/server/learning-files.js');
const { createCourse, saveCourse } = await import('../src/lib/server/courses.js');
const { moduleQuiz } = await import('../src/lib/course-content.js');
const { learnerCourse, study } = await import('../src/lib/server/lms.js');
const { handler } = await import('../build/handler.js');

const admin = { id:null, admin:true, label:'Demo author' };
await adminDb.createInitialAdmin('demo-author',randomBytes(24).toString('hex'));
const key = createCourse(admin);
const quiz = moduleQuiz(80,[
	{prompt:'Which file format keeps the badge artwork editable as vector paths?',
		choices:['JPEG','SVG','PNG'],correct:1},
	{type:'multiple',prompt:'Which two details belong in the project brief?',
		choices:['Finished width','Screen brightness','Material','Desktop wallpaper'],correct:[0,2]},
	{type:'boolean',prompt:'A vector drawing can be resized without becoming pixelated.',
		choices:['True','False'],correct:0},
	{type:'short',prompt:'What material did the club choose for the badge?',
		correct:['Birch','Birch plywood','Plywood'],caseSensitive:false},
	{type:'numeric',prompt:'What is the target badge width in millimeters? Allow ±0.5 mm.',
		correct:60,tolerance:0.5}
]);
quiz.title = 'Badge design check';
quiz.feedback = {results:true,answers:true,explanations:true};
const explanations = [
	'SVG stores editable paths. JPEG and PNG store pixels.',
	'The brief needs the finished dimensions and material, which determine how the badge is made.',
	'Vector paths describe shapes mathematically, so they stay sharp at different scales.',
	'The club selected birch plywood for its badges.',
	'The target is 60 mm. The accepted range includes both 59.5 and 60.5 mm.'
];
quiz.questions.forEach((q,i) => q.explanation = explanations[i]);
// Use the same on-disk upload and page format as an author's lesson.
const badge = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 380 240" width="760" height="480">
	<rect width="380" height="240" fill="#f6eee0"/>
	<path fill="#ebc28e" stroke="#75452d" stroke-width="6" d="M64 58Q190 -15 316 58V152Q190 296 64 152Z"/>
	<circle cx="232" cy="73" r="24" fill="#b54a24"/>
	<path fill="#254544" d="M82 142L165 50L209 108L243 85L298 142Z"/>
	<path fill="#f6eee0" d="M135 93L165 60L190 93L165 82Z"/>
	<text x="190" y="171" font-family="sans-serif" text-anchor="middle" font-size="20" font-weight="bold" letter-spacing="3" fill="#254544">MAKERS</text>
</svg>`)).png().toBuffer();
async function uploadImage(name,bytes) {
	const form = new FormData();
	for (const [field,value] of Object.entries({kind:'image',name,size:bytes.length,offset:0}))
		form.set(field,String(value));
	form.set('part',new Blob([bytes]));
	return (await uploadPart(admin,key,form)).file;
}
const file = await uploadImage('club-badge.png',badge);
const rich = (...blocks) => ({type:'page',doc:pageDocument(blocks)});
const first = quiz.questions[0];
first.prompt = rich(
	{type:'image',file,url:'',alt:'Wooden club badge with a mountain motif',label:'',width:20,align:'right',wrap:true},
	{type:'text',text:'Which file format keeps this badge editable as **vector paths**?'}
);
const formats = ['JPEG','SVG','PNG'];
first.choices = [];
for (const format of formats) {
	const icon = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="152" viewBox="0 0 240 76">
		<rect width="240" height="76" rx="9" fill="#edf3f5"/>
		<path d="M25 13H53L68 28V63H25Z" fill="white" stroke="#255260" stroke-width="3"/>
		<path d="M53 13V28H68" fill="none" stroke="#255260" stroke-width="3"/>
		<path d="M31 55L43 37L51 47L56 42L63 55Z" fill="#c45c34"/>
		<text x="93" y="50" fill="#193b47" font-size="35" font-family="sans-serif" font-weight="bold">${format}</text>
	</svg>`)).png().toBuffer();
	first.choices.push(rich({type:'image',file:await uploadImage(format+'.png',icon),url:'',label:'',alt:format+' file',width:26,align:'left',wrap:false}));
}
first.explanation = rich({type:'note',text:'**SVG** stores editable paths. JPEG and PNG store pixels.'});
const brief = pageDocument([
	{type:'image',file,url:'',label:'Badge concept',alt:'A wooden club badge with mountains and a red sun',width:32,align:'right',wrap:true},
	{type:'text',text:'The makers club needs a new badge. Prepare a drawing that another member can resize for future projects. Use vector paths so the artwork stays sharp at any size.'},
	{type:'heading',text:'Badge specifications'}
]);
const rows = [['Detail','Requirement'],['Material','Birch plywood'],['Finished width','60 mm (±0.5 mm)'],['Artwork','Editable SVG file']];
brief.content.push({type:'table',content:rows.map((row,i) => ({type:'table_row',content:row.map(text => ({
	type:i ? 'table_cell' : 'table_header',content:pageDocument([{type:'text',text}]).content
}))}))});
brief.content.push({type:'note',content:pageDocument([
	{type:'text',text:'Before sharing the project brief'},
	{type:'bullets',text:'Record the material and finished width.\nCheck that the paths are still editable.'}
]).content});
const content = {
	feedback:{results:true},
	modules:[{title:'Project planning',lessons:[{title:'The design brief',blocks:[{type:'page',doc:brief}]}],quiz}],
	quiz:[{type:'boolean',prompt:'The project brief calls for a birch plywood badge.',choices:['True','False'],correct:0},
		{type:'short',prompt:'Enter the three-letter file extension used for the vector drawing.',correct:['SVG','.svg'],caseSensitive:false}]
};
saveCourse(admin,key,new URLSearchParams({operation:'publish',revision:1,title:'Design a club badge',
	summary:'Review a short project brief, then try all five question types in one module quiz.',
	content:JSON.stringify(content),passing:100,days:0}));

let number = 0;
function freshLearner() {
	const email = 'learner'+(++number)+'@example.org';
	const {id} = saveMember(new URLSearchParams({name:'Demo learner '+number,email}));
	const view = learnerCourse(id,key);
	if (view) {
		study(id,key,new URLSearchParams({operation:'start',revision:0}));
		// Start at the sample quiz. Previous opens its one-lesson project brief.
		if (view.course.content.modules[0].quiz && view.course.content.modules[0].lessons.length === 1)
			study(id,key,new URLSearchParams({operation:'lesson',revision:1,index:0}));
	}
	return startSession(email,id);
}

const landing = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>MakerPass · Learning demo</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f8fafc;color:#17202d;font:16px/1.55 system-ui}
header{background:#2d2d2d;color:white;padding:16px max(20px,calc((100vw - 880px)/2));font-size:20px;font-weight:750}
header span{color:#ffae86}main{max-width:920px;margin:7vh auto;padding:0 20px}
h1,h2{letter-spacing:-.035em;margin:0;line-height:1.25}h1{font-size:clamp(28px,5vw,42px)}
p{color:#475569}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:20px;margin:32px 0}
form{display:flex;flex-direction:column;background:white;border:1px solid #dce1e8;border-radius:14px;padding:26px}
b{color:#a43a15;font-size:12px;text-transform:uppercase;letter-spacing:.1em;margin-bottom:10px}
button{font:600 15px system-ui;cursor:pointer;margin-top:auto;color:white;background:#bc491f;border:0;border-radius:8px;padding:13px}
form+form button{background:#293443}button:hover{filter:brightness(.92)}small{color:#526070}
</style>
<header>MakerPass <span> / </span> Learning demo</header>
<main><h1>Design a club badge</h1><p>Try a quiz with illustrated answers and formatted feedback, or edit the lesson and questions yourself.</p>
<section>
<form method="post" action="/demo/learn"><b>Learner</b><h2>Take the quiz</h2>
<p>Start at the five-question design check. Choose Previous to read the project brief. Each visit from here creates a fresh learner.</p>
<button>Try as a new learner →</button></form>
<form method="post" action="/demo/edit"><b>Author</b><h2>Edit the course</h2>
<p>Open Badge design check to edit the questions, images and explanations. Choose The design brief to edit the lesson.</p>
<button>Edit sample course →</button></form>
</section><small>Local demo · Changes stay in a temporary database. Return to /demo to switch roles.</small></main></html>`;

createServer((req,res) => {
	if (req.headers.host !== address) return res.writeHead(403).end();
	// Keep demo cookies separate from any other MakerPass instance on loopback.
	const cookies = Object.fromEntries((req.headers.cookie || '').split('; ').map(pair => pair.split('=')));
	req.headers.cookie = 'portal='+(cookies['learner_'+port] || '')+'; session='+(cookies['author_'+port] || '');
	if (req.url !== '/demo' && req.url !== '/demo/learn' && req.url !== '/demo/edit') return handler(req,res);
	res.setHeader('Cache-Control','no-store');
	res.setHeader('X-Frame-Options','DENY');
	if (req.url === '/demo') return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(landing);
	if (req.method !== 'POST' || req.headers.origin !== origin) return res.writeHead(403).end();
	const edit = req.url === '/demo/edit';
	const cookie = edit ? 'author_'+port+'='+sessionDb.create(adminDb.getAdmin().id) : 'learner_'+port+'='+freshLearner();
	res.setHeader('Set-Cookie',cookie+'; Path=/; SameSite=Strict; HttpOnly');
	res.writeHead(303,{Location:(edit ? '/training/' : '/learning/')+key}).end();
}).listen(port,host,() => console.log('Learning demo · '+origin+'/demo'));
