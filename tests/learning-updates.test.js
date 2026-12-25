import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, truncateSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { uploadCourseFile } from '../src/lib/course-upload.js';
import { chunkSize } from '../src/lib/course-content.js';

process.env.DB_PATH = ':memory:';
const storage = mkdtempSync(join(tmpdir(), 'makerpass-files-'));
process.env.LMS_UPLOAD_DIR = storage;
after(() => rmSync(storage, { recursive: true, force: true }));
const { getDb, resourceDb } = await import('../src/lib/database.js');
const { createCourse, editorCourse, saveCourse, assignRoles } = await import('../src/lib/server/courses.js');
const { learnerCourse, study } = await import('../src/lib/server/lms.js');
const { startSession } = await import('../src/lib/server/portal.js');
const { uploadPart, serveFile } = await import('../src/lib/server/learning-files.js');
const { saveMember } = await import('../src/lib/server/members.js');
const { configureTraining, memberTraining } = await import('../src/lib/server/training.js');
const { onboardingStatus } = await import('../src/lib/server/onboarding.js');

const db = getDb();
const admin = { admin:true, id:null, label:'Admin' };
const form = data => new URLSearchParams(data);
const text = { type:'text', text:'Check in.' };
function member(name) {
	const email = name + '@example.org';
	const { id } = saveMember(form({ name, email }));
	const token = startSession(email,id);
	return { id, cookies: { get: key => key === 'portal' ? token : undefined } };
}
function save(key, revision, operation, blocks = [text], fields = {}, actor = admin) {
	const content = { modules: [{ title:'Visits', lessons:[{ title:'Check-in', blocks }] }], quiz:[] };
	return saveCourse(actor,key,form({ operation, revision, title:'Orientation', passing:80, days:0,
		summary:'', content:JSON.stringify(content), ...fields }));
}
function upload(key, kind, name, bytes, extra = {}, actor = admin) {
	const data = new FormData();
	for (const [k,v] of Object.entries({kind,name,size:bytes.length,offset:0,...extra})) data.set(k,String(v));
	data.set('part',new Blob([bytes]));
	return uploadPart(actor,key,data);
}
function get(file, user, range, method = 'GET') {
	return serveFile({ params:{file}, cookies:user.cookies, request:new Request('http://localhost/learning/files/'+file,
		{method, headers:range ? { range } : {}}) });
}
const block = (type, file) => ({type, file, url:'', label:'', alt:'Check-in desk'});

test('rich lesson pages retain uploaded media and document permissions through publication and copying', async () => {
	const key = createCourse(admin);
	const reader = member('PageReader');
	const png = readFileSync(new URL('../static/img/logo.png',import.meta.url));
	const image = await upload(key,'image','example.png',png);
	const pdf = await upload(key,'document','instructions.pdf',Buffer.from('%PDF-1.7\n%%EOF'));
	const page = {type:'page',doc:{type:'doc',content:[
		{type:'paragraph',content:[{type:'text',text:'View the diagram.'}]},
		{type:'media',attrs:{resource:block('image',image.file)}}
	]}};
	const blocks = [page,block('document',pdf.file)];
	save(key,1,'save',blocks);
	assert.throws(() => get(image.file,reader),{status:404});
	save(key,2,'publish',blocks);
	assert.equal(get(image.file,reader).status,200);
	assert.equal(get(pdf.file,reader).status,200);
	const copy = createCourse(admin,key);
	save(copy,1,'publish',blocks);
	save(key,3,'update');
	assert.equal(get(image.file,reader).status,200);
	save(copy,2,'update');
	assert.throws(() => get(image.file,reader),{status:404});
	assert.throws(() => get(pdf.file,reader),{status:404});
});

test('publishing routine edits preserves certificates and links, recertification closes all access until retrained', () => {
	const key = createCourse(admin);
	const {id} = member('Pat');
	const other = member('Jordan').id;
	save(key,1,'publish');
	const machine = resourceDb.create({type:'machine',manual_usage:true,name:'Saw'});
	configureTraining(machine.resourceId,form({operation:'add',course:key}));
	const requirement = db.prepare('SELECT id FROM machine_requirements WHERE course=?').get(key).id;
	db.prepare("INSERT INTO training_signoffs(requirement_id,member_id,note) VALUES(?,?,'Practical')").run(requirement,other);
	db.prepare('INSERT INTO member_onboarding(member_id,course) VALUES(?,?)').run(id,key);
	const learner = () => learnerCourse(id,key);
	const advance = operation => study(id,key,form({operation,index:0,revision:learner().progress?.revision || 0}));
	advance('start');
	advance('lesson');
	const old = learner().certificate;
	const next = {type:'note',text:'Use the side door.'};
	save(key,2,'revise',[next],{title:'New title',recertify:1});
	assert.equal(editorCourse(admin,key).recertify,true);
	assert.equal(learner().course.title,'Orientation');
	assert.deepEqual(learner().course.content.modules[0].lessons[0].blocks,[text]);
	assert.deepEqual(learner().certificate, old);
	assert.throws(() => save(key,2,'update',[next],{recertify:1}), /changed/);
	assert.throws(() => save(key,3,'update',[],{recertify:1}), /lesson content/);
	assert.throws(() => save(key,3,'update',[next],{recertify:1},{id:other,creator:true}));
	save(key,3,'update',[next],{title:'New title'});
	assert.deepEqual(learner().certificate,old);
	assert.equal(learner().course.title,'New title');
	assert.equal(memberTraining(id)[0].title,'New title');
	assert.equal(memberTraining(other)[0].trained,1);
	assert.equal(onboardingStatus(id).trained,1);
	assert.equal(editorCourse(admin,key).hasEdits,false);
	save(key,4,'update',[text],{recertify:1});
	assert.equal(learner().certificate.validity,'Expired');
	assert.equal(learner().certificate.certificate,old.certificate);
	assert.equal(memberTraining(id)[0].trained,0);
	assert.equal(memberTraining(other)[0].trained,0);
	assert.equal(onboardingStatus(id).trained,0);
	advance('start');
	advance('lesson');
	assert.notEqual(learner().certificate.certificate,old.certificate);
	assert.equal(onboardingStatus(id).trained,1);
	assert.equal(memberTraining(id)[0].trained,1);
});

test('recertification resets pending reviews and rejects stale progress without affecting another course', () => {
	const {id} = member('Alex');
	const key = createCourse(admin);
	save(key,1,'publish',[text],{practical:'on'});
	study(id,key,form({operation:'start',revision:0}));
	study(id,key,form({operation:'lesson',revision:1,index:0}));
	const pending = learnerCourse(id,key).progress;
	assert.equal(pending.state,'pending');
	const unrelated = createCourse(admin);
	save(unrelated,1,'publish');
	save(unrelated,2,'update',[text],{recertify:1});
	assert.deepEqual(learnerCourse(id,key).progress,pending);
	save(key,2,'update',[text],{practical:'on',recertify:1});
	const current = learnerCourse(id,key).progress;
	assert.equal(current.state,'studying');
	assert.equal(current.done,0);
	assert.throws(() => study(id,key,form({operation:'lesson',revision:pending.revision,index:0})),/changed/);
});

test('file access follows course ownership, draft, live, discarded, copied and archived references', async () => {
	const author = member('Kim'), reader = member('Lee');
	assignRoles(admin,form({member:author.id,creator:1}));
	const actor = {id:author.id,creator:true};
	const key = createCourse(actor);
	const png = readFileSync(new URL('../static/img/logo.png',import.meta.url));
	const {file} = await upload(key,'image','logo.png',png,{},actor);
	assert.deepEqual(Buffer.from(await get(file,author).arrayBuffer()),png);
	assert.throws(() => get(file,reader),{status:404});
	const image = block('image',file);
	save(key,1,'save',[image],{},actor);
	const copy = createCourse(actor,key);
	assert.throws(() => save(createCourse(admin),1,'publish',[image]),/completed upload/);
	assert.throws(() => save(key,2,'publish',[block('document',file)]),/completed upload/);
	save(key,2,'publish',[image]);
	assert.equal(get(file,reader).headers.get('Content-Type'),'image/png');
	assert.throws(() => get(file,{cookies:{get:()=>undefined}}),{status:404});
	const pdf = await upload(key,'document','visitor guide.pdf',Buffer.from('%PDF-1.7\n%%EOF'));
	const document = block('document',pdf.file);
	save(key,3,'revise',[document]);
	assert.throws(() => get(pdf.file,reader),{status:404});
	assert.equal(get(file,reader).status,200);
	saveCourse(admin,key,form({operation:'discard',revision:4}));
	assert.equal(editorCourse(admin,key).content.modules[0].lessons[0].blocks[0].file,file);
	save(key,5,'update',[document]);
	assert.match(get(pdf.file,reader).headers.get('Content-Disposition'),/^attachment;.*visitor%20guide.pdf/);
	assert.throws(() => get(file,reader),{status:404});
	save(copy,1,'publish',[image]);
	assert.equal(get(file,reader).status,200);
	saveCourse(admin,copy,form({operation:'archive',revision:2}));
	assert.throws(() => get(file,reader),{status:404});
});

test('large video chunks stay private until complete and support range and suffix reads', async () => {
	const key = createCourse(admin);
	const user = member('Taylor');
	const first = Buffer.alloc(chunkSize,1);
	first.write('ftypisom',4);
	const last = Buffer.from('end');
	const size = chunkSize + last.length;
	const {file} = await upload(key,'video','demo.mp4',first,{size});
	const video = block('video',file);
	assert.throws(() => save(key,1,'publish',[video]),/completed upload/);
	const extra = {file,offset:chunkSize,size};
	await assert.rejects(upload(createCourse(admin),'video','demo.mp4',last,extra),/upload changed/);
	await upload(key,'video','demo.mp4',last,extra);
	await assert.rejects(upload(key,'video','demo.mp4',last,extra),/upload changed/);
	save(key,1,'publish',[video]);
	const range = get(file,user,'bytes='+(chunkSize-1)+'-'+(size-1));
	assert.equal(range.status,206);
	assert.equal(range.headers.get('Content-Range'),`bytes ${chunkSize-1}-${size-1}/${size}`);
	assert.deepEqual(new Uint8Array(await range.arrayBuffer()),new Uint8Array([1,...last]));
	assert.equal(await get(file,user,'bytes=-3').text(),'end');
	assert.equal(get(file,user,'bytes='+size+'-').status,416);
	assert.equal((await get(file,user).arrayBuffer()).byteLength,size);
});

test('reject unsupported, oversized, mislabelled and unauthorized uploads', async () => {
	const key = createCourse(admin);
	const bytes = Buffer.from('<html>');
	await assert.rejects(upload(key,'image','x.svg',bytes),/supported/);
	await assert.rejects(upload(key,'image','x.png',bytes),/contents/);
	await assert.rejects(upload(key,'document','x.pdf',bytes),/contents/);
	await assert.rejects(upload(key,'video','x.mp4',bytes,{size:251*1024*1024}),/250 MiB/);
	await assert.rejects(upload(key,'document','x.txt',bytes,{},{id:123,creator:true}),/unavailable/);
});

test('course builder sends ordered multipart chunks and stops on failure', async () => {
	const key = createCourse(admin);
	const file = new File([Buffer.alloc(4), 'ftypisom', Buffer.alloc(chunkSize * 2)], 'workshop.mp4');
	const progress = [], offsets = [];
	const id = await uploadCourseFile('video', file, async part => {
		offsets.push(Number(part.get('offset')));
		const data = await uploadPart(admin, key, part);
		return { type: 'success', data };
	}, n => progress.push(n));
	assert.deepEqual(offsets, [0,chunkSize,2*chunkSize]);
	assert.deepEqual(progress, [49,99,100]);
	save(key,1,'publish',[block('video',id)]);
	const response = get(id,member('Morgan'));
	assert.deepEqual(await response.arrayBuffer(),await file.arrayBuffer());
	await assert.rejects(uploadCourseFile('video',file,async () =>
		({type:'failure',data:{error:'Interrupted'}}), () => assert.fail()), /Interrupted/);
});


test('disk files use server IDs, stay outside SQLite, and are checked before attaching and serving', async () => {
	const key = createCourse(admin);
	const user = member('Robin');
	const data = Buffer.from('Read this first');
	const { file } = await upload(key,'document','notes.txt',data);
	const path = join(storage,file + '.lmsfile');
	assert.deepEqual(readFileSync(path),data);
	assert.equal(existsSync(join(storage,'notes.txt')),false);
	assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='learning_chunks'").get(),undefined);
	assert.ok(!db.pragma('table_info(learning_files)').some(c => c.type === 'BLOB'));
	save(key,1,'publish',[block('document',file)]);
	const head = get(file,user,undefined,'HEAD');
	assert.equal(head.body,null);
	assert.equal(head.headers.get('content-length'),String(data.length));
	truncateSync(path,1);
	assert.throws(() => get(file,user),{status:404});
	assert.throws(() => save(key,2,'update',[block('document',file)]),/completed upload/);
	rmSync(path);
	assert.throws(() => get(file,user),{status:404});
});

test('pruning deletes abandoned uploads from disk but keeps files linked from a copied draft', async () => {
	const key = createCourse(admin);
	const add = () => upload(key,'document','notes.txt',Buffer.from('Checklists'));
	const {file} = await add();
	save(key,1,'save',[block('document',file)]);
	const copy = createCourse(admin,key);
	save(key,2,'save');
	const abandoned = await add();
	db.prepare("UPDATE course_files SET touched=datetime('now','-2 days') WHERE course=?").run(key);
	await add();
	assert.equal(existsSync(join(storage,abandoned.file+'.lmsfile')),false);
	assert.equal(db.prepare('SELECT id FROM learning_files WHERE id=?').get(abandoned.file),undefined);
	assert.equal(existsSync(join(storage,file+'.lmsfile')),true);
	save(copy,1,'publish',[block('document',file)]);
	assert.equal(await get(file,member('Drew')).text(),'Checklists');
});

test('quiz image uploads follow course ownership, draft, publication and copy rules', async () => {
	const key = createCourse(admin);
	const reader = member('QuizImageReader');
	const png = readFileSync(new URL('../static/img/logo.png',import.meta.url));
	const files = await Promise.all(['prompt','choice','feedback'].map(name => upload(key,'image',name+'.png',png)));
	const [prompt,choice,explanation] = files.map(({file}) => ({type:'page',doc:{type:'doc',content:[
		{type:'media',attrs:{resource:block('image',file)}}
	]}}));
	const question = {prompt,choices:['Other',choice],correct:1,explanation};
	const fields = {content:JSON.stringify({modules:[{title:'Quiz',lessons:[{title:'Intro',blocks:[text]}]}],quiz:[question]})};
	assert.throws(() => save(createCourse(admin),1,'save',[text],fields),/completed upload/);
	save(key,1,'save',[text],fields);
	for (const {file} of files) assert.throws(() => get(file,reader),{status:404});
	save(key,2,'publish',[text],fields);
	const visible = JSON.stringify(learnerCourse(reader.id,key).course.content);
	assert.ok(!visible.includes(files[2].file));
	for (const {file} of files.slice(0,2)) {
		assert.ok(visible.includes(file));
		assert.equal(get(file,reader,undefined,'HEAD').status,200);
	}
	const copy = createCourse(admin,key);
	save(copy,1,'publish',[text],fields);
	save(key,3,'update');
	assert.equal(get(files[1].file,reader,undefined,'HEAD').status,200);
	save(copy,2,'update');
	for (const {file} of files) assert.throws(() => get(file,reader),{status:404});
});
