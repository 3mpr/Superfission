import { handleWispRequest } from '../_lib/wisp.js';

export function onRequest(context) {
	return handleWispRequest(context.request);
}
