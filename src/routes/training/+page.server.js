import { studioLoad, studioActions } from '$lib/server/learning-routes.js';
export const load = studioLoad(true);
export const actions = studioActions(true);
