import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState } from 'prosemirror-state';
import { wrapInList } from 'prosemirror-schema-list';
import { addColumnAfter, addRowAfter, goToNextCell, isInTable, toggleHeader } from 'prosemirror-tables';
import { continueBelow, insertBlock, insertTable, toggleCallout } from '../src/lib/lesson-commands.js';
import { pageDocument, pageSchema, mediaPlayer, tableLayout } from '../src/lib/lesson-page.js';

process.env.DB_PATH = ':memory:';
const { createCourse, editorCourse, saveCourse } = await import('../src/lib/server/courses.js');
const { learnerCourse } = await import('../src/lib/server/lms.js');
const admin = { admin:true, id:null, label:'Admin' };
function publish(doc,attachments=[]) {
	const key = createCourse(admin);
	const lesson = {title:'Overview',blocks:[{type:'page',doc},...attachments]};
	const content = {modules:[{title:'Introduction',lessons:[lesson]}],quiz:[]};
	saveCourse(admin,key,new URLSearchParams({operation:'publish',revision:1,title:'Workshop',summary:'',passing:80,days:0,content:JSON.stringify(content)}));
	return key;
}

test('existing text, formatting, lists, callouts and embeds share one editable page', () => {
	const video = {type:'video',url:'https://youtu.be/Abc_123-xyz?t=75',label:'Watch'};
	const attachment = {type:'document',url:'https://example.org/example.pdf',label:'Guide'};
	const doc = pageDocument([
		{ type:'heading',text:'Welcome' },{ type:'text',text:'**Bold** and *italic*\n`code`' },
		{ type:'steps',text:'First\nSecond' }, { type:'note',text:'Remember' },video,
		{ type:'bullets',text:'One\nTwo' },attachment,{ type:'warning',text:'Caution' }
	]);
	const page = pageSchema.nodeFromJSON(doc);
	page.check();
	assert.deepEqual(doc.content.map(n => n.type),['heading','paragraph','ordered_list','note','media','bullet_list','warning']);
	assert.equal(page.child(1).firstChild.marks[0].type.name,'bold');
	assert.equal(page.child(2).childCount,2);
	assert.equal(mediaPlayer(video).src,'https://www.youtube-nocookie.com/embed/Abc_123-xyz?start=75');
	const key = publish(doc,[attachment]);
	const blocks = learnerCourse(1,key).course.content.modules[0].lessons[0].blocks;
	assert.ok(pageSchema.nodeFromJSON(blocks[0].doc).eq(page));
	assert.deepEqual(blocks[1],attachment);
	assert.deepEqual(editorCourse(admin,createCourse(admin,key)).content.modules[0].lessons[0].blocks,blocks);
});

test('page markup is restricted, links and inline files are validated, and empty pages cannot publish', () => {
	const page = node => ({type:'doc',content:[node]});
	const link = href => page({type:'paragraph',content:[{type:'text',text:'Link',marks:[{type:'link',attrs:{href}}]}]});
	assert.doesNotThrow(() => publish(link('https://example.org')));
	assert.throws(() => publish(link('javascript:alert(1)')),/HTTPS/);
	assert.throws(() => publish(page({type:'iframe'})),/structure/);
	assert.throws(() => publish(page({type:'paragraph'})),/lesson content/);
	assert.throws(() => publish(page({type:'media',attrs:{resource:{type:'image',url:'https://example.org/diagram.jpg',label:'',alt:''}}})),/Describe/);
	assert.throws(() => publish(page({type:'media',attrs:{resource:{type:'video',url:'',label:'',file:'unknown'}}})),/completed upload/);
	assert.throws(() => publish(page({type:'media',attrs:{resource:{type:'page'}}})),/resource/);
});

function edit(doc) {
	let state = EditorState.create({doc:pageSchema.nodeFromJSON(doc)});
	return {
		get state() { return state; },
		run(command) {
			assert.ok(command(state,tr => state = state.apply(tr)));
			state.doc.check();
		}
	};
}

const {nodes} = pageSchema;
const publishedPage = doc => learnerCourse(1,publish(doc)).course.content.modules[0].lessons[0].blocks[0].doc;

test('older inline callouts keep marks, line breaks and empty paragraphs when opened or saved', () => {
	const doc = {type:'doc',content:[
		{type:'note',content:[{type:'text',text:'Remember',marks:[{type:'bold'}]},{type:'hard_break'},{type:'text',text:'This'}]},
		{type:'warning'}
	]};
	const upgraded = pageSchema.nodeFromJSON(pageDocument([{type:'page',doc}]));
	upgraded.check();
	assert.equal(upgraded.firstChild.firstChild.firstChild.marks[0].type.name,'bold');
	assert.equal(upgraded.firstChild.firstChild.child(1).type.name,'hard_break');
	assert.equal(upgraded.lastChild.firstChild.type,nodes.paragraph);
	assert.equal(doc.content[0].content[0].type,'text');
	assert.deepEqual(publishedPage(doc),upgraded.toJSON());
});

test('notes and warnings can contain new lists, wrap existing lists and be removed without losing them', () => {
	for (const list of [nodes.bullet_list,nodes.ordered_list]) {
		const editor = edit(pageDocument([{type:'text',text:'Checklist'}]));
		editor.run(toggleCallout(nodes.note));
		editor.run(wrapInList(list));
		editor.run(toggleCallout(nodes.warning));
		assert.equal(editor.state.doc.firstChild.firstChild.type,list);
		editor.run(toggleCallout(nodes.warning));
		assert.equal(editor.state.doc.firstChild.type,list);
		editor.run(toggleCallout(nodes.note));
		editor.run(continueBelow);
		assert.equal(editor.state.doc.lastChild.type,nodes.paragraph);
		assert.equal(editor.state.selection.$from.depth,1);
		assert.ok(pageSchema.nodeFromJSON(publishedPage(editor.state.doc.toJSON())).eq(editor.state.doc));
	}
});

test('tables support navigation, row and column editing, header toggles and exiting a nested table', () => {
	const editor = edit(pageDocument([]));
	editor.run(toggleCallout(nodes.warning));
	editor.run(insertTable(2,2,true));
	assert.ok(isInTable(editor.state));
	editor.run((state,dispatch) => { dispatch(state.tr.insertText('Material')); return true; });
	editor.run(goToNextCell(1));
	editor.run(addRowAfter);
	editor.run(addColumnAfter);
	editor.run(toggleHeader('column'));
	const table = editor.state.doc.firstChild.firstChild;
	assert.equal(table.childCount,3);
	assert.equal(table.child(1).childCount,3);
	assert.equal(table.firstChild.lastChild.type,nodes.table_header);
	assert.equal(table.lastChild.firstChild.type,nodes.table_header);
	editor.run(continueBelow);
	assert.equal(editor.state.selection.$from.node(-1).type,nodes.warning);
	editor.run(continueBelow);
	assert.equal(editor.state.selection.$from.depth,1);
	assert.ok(pageSchema.nodeFromJSON(publishedPage(editor.state.doc.toJSON())).eq(editor.state.doc));
});

test('merged cells and column sizes survive publication, invalid spans and broken grids fail', () => {
	const cell = (attrs = {}) => ({type:'table_cell',attrs,content:[{type:'paragraph',content:[{type:'text',text:'Data'}]}]});
	const doc = (attrs = {}) => ({type:'doc',content:[{type:'table',content:[
		{type:'table_row',content:[cell({colspan:2,colwidth:[80,100],...attrs})]},
		{type:'table_row',content:[cell({colwidth:[80]}),cell({colwidth:[100]})]}
	]}]});
	assert.deepEqual(tableLayout(publishedPage(doc()).content[0]),{widths:[80,100],total:180,fixed:true});
	for (const attrs of [{colspan:1,colwidth:null},{rowspan:3},{colspan:99999999},{rowspan:-2},{colwidth:['x',50]}]) {
		assert.throws(() => publish(doc(attrs)),/table|formatting/);
	}
});

test('image wrapping and video layouts survive publication with only safe dimensions and alignment', () => {
	const image = {type:'image',url:'https://example.org/example.png',alt:'Badge',label:'',align:'right',wrap:true,width:40};
	const video = {type:'video',url:'https://youtu.be/Abc_123-xyz',label:'',align:'center',wrap:false,width:60};
	const doc = pageDocument([image,video]);
	assert.deepEqual(publishedPage(doc),doc);
	for (const resource of [{...image,align:'center'},{...image,width:81},{...image,width:'35px'},{...video,wrap:true},{...video,align:'top'}]) {
		assert.throws(() => publish(pageDocument([resource])),/media width/);
	}
});

test('inserting an image in an empty note or cell leaves a text cursor for wrapping', () => {
	for (const prepare of [toggleCallout(nodes.note),insertTable(1,1,false)]) {
		const editor = edit(pageDocument([]));
		editor.run(prepare);
		const resource = {type:'image',url:'https://example.org/badge.png',label:'',alt:'Badge',align:'left',width:30,wrap:true};
		editor.run(insertBlock(nodes.media.create({resource})));
		assert.equal(editor.state.selection.$from.parent.type,nodes.paragraph);
		editor.run((state,dispatch) => { dispatch(state.tr.insertText('Badge description')); return true; });
		const parent = editor.state.selection.$from.node(-1);
		assert.equal(parent.firstChild.type,nodes.media);
		assert.equal(parent.lastChild.textContent,'Badge description');
		assert.ok(pageSchema.nodeFromJSON(publishedPage(editor.state.doc.toJSON())).eq(editor.state.doc));
	}
});
