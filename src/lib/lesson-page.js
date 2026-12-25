import { Schema } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';
import { mediaSource, validResource, youtubeEmbed } from './course-content.js';

const textBlock = (tag, extra = {}) => ({
	group:'block', content:'inline*', parseDOM:[{tag}], toDOM:() => [tag,0], ...extra
});
const list = tag => ({ group:'block', content:'list_item+', parseDOM:[{tag}], toDOM:() => [tag,0] });
const callout = (kind, title) => ({
	group:'block', content:'block+', defining:true,
	parseDOM:[{tag:'aside[data-kind="'+kind+'"]',contentElement:'div'}],
	toDOM:() => ['aside',{'data-kind':kind},['strong',{contenteditable:'false'},title],['div',0]]
});
const mark = (...tags) => ({ parseDOM:tags.map(tag => ({tag})), toDOM:() => [tags[0],0] });

export const tableLimits = { rows:200, columns:40, minWidth:64 };
export function validCell({colspan = 1, rowspan = 1, colwidth = null} = {}) {
	return Number.isInteger(colspan) && colspan > 0 && colspan <= tableLimits.columns &&
		Number.isInteger(rowspan) && rowspan > 0 && rowspan <= tableLimits.rows &&
		(colwidth === null || (Array.isArray(colwidth) && colwidth.length === colspan &&
			colwidth.every(w => Number.isInteger(w) && w >= 0 && w <= 10000)));
}

const tables = tableNodes({tableGroup:'block',cellContent:'block+'});
// Don't pass arbitrary spans from clipboard HTML to the table layout algorithm.
for (const cell of [tables.table_cell,tables.table_header]) {
	const rule = cell.parseDOM[0];
	const read = rule.getAttrs;
	rule.getAttrs = dom => {
		const attrs = read(dom);
		return validCell(attrs) ? attrs : {};
	};
}

export function tableLayout(table) {
	const widths = table.content[0].content.flatMap(({attrs}) =>
		attrs.colwidth || Array(attrs.colspan).fill(0));
	const total = widths.reduce((sum,w) => sum + (w || tableLimits.minWidth),0);
	return {widths, total, fixed:widths.every(Boolean)};
}

export function mediaLayout(resource) {
	const align = ['left','center','right'].includes(resource.align) ? resource.align : 'left';
	const wrap = resource.type === 'image' && resource.wrap === true && align !== 'center';
	const width = Number.isInteger(resource.width)
		? Math.max(10,Math.min(wrap ? 80 : 100,resource.width)) : wrap ? 40 : 100;
	return {width,align,wrap};
}

export function mediaPlayer(resource) {
	const src = mediaSource(resource);
	if (resource.type !== 'video') return null;
	const youtube = youtubeEmbed(src);
	if (youtube) return { type:'iframe', src:youtube };
	if (src && (resource.file || /\.(webm|mp4|mov)([?#]|$)/i.test(src))) return { type:'video', src };
	return null;
}

function editorMedia({attrs:{resource}}) {
	const player = mediaPlayer(resource);
	const src = mediaSource(resource);
	const {width,align,wrap} = mediaLayout(resource);
	const figure = ['figure', { class:'page-media', title:'Edit '+resource.type, 'data-resource':JSON.stringify(resource),
		'data-sized':!!resource.width, 'data-align':align, 'data-wrap':String(wrap), style:'width:'+width+'%' }];
	if (resource.type === 'image' && src) figure.push(['img',{src,alt:resource.alt,referrerpolicy:'no-referrer'}]);
	if (player) figure.push([player.type, {src:player.src, title:resource.label || 'Lesson video', tabindex:'-1',
		loading:'lazy', preload:'metadata', referrerpolicy:'strict-origin-when-cross-origin'}]);
	figure.push(['figcaption', resource.label || resource.filename || resource.url || 'Edit '+resource.type]);
	if (resource.type !== 'link') figure.push(['span',{'data-resize':'',title:'Drag to resize','aria-hidden':'true'}]);
	return figure;
}

function pastedMedia(dom) {
	try {
		const r = JSON.parse(dom.getAttribute('data-resource'));
		if (!['image','video','link'].includes(r.type) || !mediaSource(r)) return false;
		const source = mediaSource(r).startsWith('/') ? {file:r.file,filename:String(r.filename || ''),url:''} : {url:r.url};
		return {resource:{ type:r.type, ...source, ...mediaLayout(r), label:String(r.label || ''), alt:String(r.alt || '') }};
	} catch { return false; }
}

// One restricted schema for editing and storage. Neither pasted HTML nor arbitrary
// iframe markup is stored. Links and media are checked again on the server.
export const pageSchema = new Schema({
	nodes:{
		doc:{content:'block+'},
		paragraph:textBlock('p'),
		heading:textBlock('h3',{parseDOM:[{tag:'h1'},{tag:'h2'},{tag:'h3'}]}),
		subheading:textBlock('h4'),
		note:callout('note','Note'),
		warning:callout('warning','Safety warning'),
		...tables,
		bullet_list:list('ul'),
		ordered_list:list('ol'),
		list_item:{content:'paragraph block*',defining:true,parseDOM:[{tag:'li'}],toDOM:() => ['li',0]},
		divider:{group:'block',parseDOM:[{tag:'hr'}],toDOM:() => ['hr']},
		media:{group:'block',atom:true,draggable:true,attrs:{resource:{}},toDOM:editorMedia,
			parseDOM:[{tag:'figure[data-resource]',getAttrs:pastedMedia}]},
		text:{group:'inline'},
		hard_break:{inline:true,group:'inline',selectable:false,parseDOM:[{tag:'br'}],toDOM:() => ['br']}
	},
	marks:{
		link:{attrs:{href:{}},inclusive:false,
			parseDOM:[{tag:'a[href]',getAttrs:el => validResource(el.getAttribute('href')) ? {href:el.getAttribute('href')} : false}],
			toDOM:m => ['a',{href:m.attrs.href,rel:'noreferrer',target:'_blank'},0]},
		bold:mark('strong','b'), italic:mark('em','i'), underline:mark('u'), strike:mark('s','del'), code:mark('code')
	}
});

function inline(text, literal) {
	const result = [];
	text.split('\n').forEach((line,i) => {
		if (i) result.push({type:'hard_break'});
		const parts = literal ? [line] : line.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
		parts.forEach((part,j) => {
			if (!part) return;
			if (!(j%2)) result.push({type:'text',text:part});
			else {
				const type = part.startsWith('**') ? 'bold' : part.startsWith('*') ? 'italic' : 'code';
				const n = type === 'bold' ? 2 : 1;
				result.push({type:'text',text:part.slice(n,-n),marks:[{type}]});
			}
		});
	});
	return result;
}

// Earlier pages stored the text and marks directly in the callout.
export function upgradePage(node) {
	if ((node.type === 'note' || node.type === 'warning') &&
		(!node.content?.length || ['text','hard_break'].includes(node.content[0].type))) {
		return {...node,content:[{type:'paragraph',content:node.content ?? []}]};
	}
	return node.content ? {...node,content:node.content.map(upgradePage)} : node;
}

// Existing blocks are converted when editing. Keep old lessons untouched until
// the author changes the page, and keep downloads separate from the editable text.
export function pageDocument(blocks, literal = false) {
	const content = [];
	for (const block of blocks) {
		if (block.type === 'page') content.push(...block.doc.content);
		else if (block.type === 'document') continue;
		else if (['video','image','link'].includes(block.type)) content.push({type:'media',attrs:{resource:block}});
		else if (block.type === 'bullets' || block.type === 'steps') {
			const items = block.text.split('\n').map(line => line.trim()).filter(Boolean);
			if (items.length) content.push({ type:block.type === 'steps' ? 'ordered_list' : 'bullet_list',
				content:items.map(item => ({type:'list_item',content:[{type:'paragraph',content:inline(item,literal)}]})) });
		} else content.push({type:block.type === 'text' ? 'paragraph' : block.type, content:inline(block.text,literal || block.type === 'heading')});
	}
	return upgradePage({ type:'doc', content:content.length ? content : [{type:'paragraph'}] });
}
