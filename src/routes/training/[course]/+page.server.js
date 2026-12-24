import { editorLoad, editorActions } from '$lib/server/learning-routes.js';
export const load = editorLoad(true);
export const actions = editorActions(true);
