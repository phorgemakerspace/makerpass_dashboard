import { NodeRange } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import { mediaLayout, pageSchema } from './lesson-page.js';

const {nodes} = pageSchema;

export function ancestor(selection, ...types) {
	const start = selection.$from;
	for (let depth = start.depth; depth > 0; depth--) {
		const node = start.node(depth);
		if (types.includes(node.type)) return {type:node.type, node, depth, pos:start.before(depth)};
	}
}

export function toggleCallout(type) {
	return (state,dispatch) => {
		const {selection,tr,doc} = state;
		const current = ancestor(selection,nodes.note,nodes.warning);
		if (current) {
			const {pos,depth,node} = current;
			if (selection.to > pos + node.nodeSize - 1) return false;
			if (type !== node.type) tr.setNodeMarkup(pos,type);
			else {
				const range = new NodeRange(doc.resolve(pos+1),doc.resolve(pos+node.nodeSize-1),depth);
				tr.lift(range,depth-1);
			}
		} else {
			// A list item must start with a paragraph. Include the list itself
			// when adding a callout to an existing list.
			const range = selection.$from.blockRange(selection.$to,
				parent => parent.type !== nodes.list_item && parent.canReplaceWith(0,0,type));
			if (!range || !type.validContent(range.parent.content.cutByIndex(range.startIndex,range.endIndex))) return false;
			tr.wrap(range,[{type}]);
		}
		dispatch(tr.scrollIntoView());
		return true;
	};
}

export function continueBelow(state, dispatch) {
	const current = ancestor(state.selection,nodes.note,nodes.warning,nodes.table);
	if (!current) return false;
	const pos = current.pos + current.node.nodeSize;
	const tr = state.tr;
	if (tr.doc.resolve(pos).nodeAfter?.type !== nodes.paragraph) tr.insert(pos,nodes.paragraph.create());
	dispatch(tr.setSelection(TextSelection.create(tr.doc,pos+1)).scrollIntoView());
	return true;
}

// ProseMirror may split a paragraph or move insertion to a sibling. Find
// the inserted node in the resulting tree before placing the text cursor.
export function insertBlock(node,position) {
	return (state,dispatch) => {
		const tr = state.tr;
		if (position != null) tr.setNodeMarkup(position,node.type,node.attrs);
		else {
			tr.replaceSelectionWith(node);
			let start;
			tr.doc.descendants((child,pos) => {
				if (child === node) start = pos;
				return start == null;
			});
			if (start == null) return false;
			const after = start + node.nodeSize;
			if (node.type === nodes.table) {
				if (tr.doc.lastChild === node) tr.insert(after,nodes.paragraph.create());
				tr.setSelection(TextSelection.near(tr.doc.resolve(start+1)));
			} else {
				// Keep a place to type after an atom, including inside a note or cell.
				if (tr.doc.resolve(after).nodeAfter?.type !== nodes.paragraph)
					tr.insert(after,nodes.paragraph.create());
				tr.setSelection(TextSelection.create(tr.doc,after+1));
			}
		}
		dispatch(tr.scrollIntoView());
		return true;
	};
}

export function insertTable(rows,columns,header) {
	const table = nodes.table.create(null,Array.from({length:rows},(_,i) => {
		const cell = header && !i ? nodes.table_header : nodes.table_cell;
		return nodes.table_row.create(null,Array.from({length:columns},() => cell.createAndFill()));
	}));
	return insertBlock(table);
}

// Only preview the width while dragging. Commit a single undoable change on release.
export function resizeMedia(view,event) {
	const handle = event.target.closest('[data-resize]');
	if (!handle || event.button !== 0) return false;
	const figure = handle.parentElement;
	const parent = figure.parentElement;
	const pos = view.posAtDOM(parent,Array.prototype.indexOf.call(parent.childNodes,figure));
	const node = view.state.doc.nodeAt(pos);
	if (node?.type !== nodes.media) return false;
	event.preventDefault();
	const {resource} = node.attrs;
	const layout = mediaLayout(resource);
	const direction = layout.align === 'right' ? -1 : layout.align === 'center' ? 2 : 1;
	const css = getComputedStyle(parent);
	const available = parent.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
	const origin = event.clientX;
	let width = layout.width;
	handle.setPointerCapture(event.pointerId);
	function move(e) {
		const delta = (e.clientX-origin) * direction / available * 100;
		width = mediaLayout({...resource,width:Math.round(layout.width+delta)}).width;
		figure.style.width = width+'%';
		figure.dataset.sized = 'true';
	}
	function finish(e) {
		handle.removeEventListener('pointermove',move);
		handle.removeEventListener('pointerup',finish);
		handle.removeEventListener('lostpointercapture',finish);
		if (view.isDestroyed || view.state.doc.nodeAt(pos) !== node) return;
		if (e.type === 'pointerup' && width !== layout.width) {
			view.dispatch(view.state.tr.setNodeMarkup(pos,null,{resource:{...resource,...layout,width}}));
		} else {
			figure.style.width = layout.width+'%';
			figure.dataset.sized = String(!!resource.width);
		}
	}
	handle.addEventListener('pointermove',move);
	handle.addEventListener('pointerup',finish);
	handle.addEventListener('lostpointercapture',finish);
	return true;
}
