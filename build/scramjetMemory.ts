import { createHash } from 'node:crypto';
import { patchSiteCompatibility } from './scramjetCompat';

// Scramjet 2.1.0 (2b2adc6) ships only a bundled rewriter. Its internal calls
// bypass the public API. Fail the build on changes to the private module layout.
const BUNDLE_SHA256 = '5c4d7c2b2ac778ee3821623cec9a7909091fa537327c6f6fd12312524b3d38b7';

// The element hooks (1733) and HTML rules (1496) share the src setter. Keep
// MediaSource blobs native for playback but expose the URL returned by the
// frame's URL.createObjectURL. Otherwise TikTok can treat its own player as
// detached, and reusing currentSrc or poster proxies an HTTP URL twice.
function patchMediaElements(source: string): string {
	const readUrl = `function readUrl(value) {
		if (value.startsWith("blob:" + e.context.prefix.origin + "/")) {
			return (0,l.IP)(value, e.context, e.meta);
		}
		return (0,l.v2)(value, e.context);
	}`;
	return source
		.replace('function f(e,t){let r={nonce:', `function f(e,t){${readUrl}let r={nonce:`)
		.replace('imagesrcset:[t.HTMLLinkElement]', 'srcset:[t.HTMLImageElement,t.HTMLSourceElement],imagesrcset:[t.HTMLLinkElement]')
		.replace('formaction:[t.HTMLButtonElement,t.HTMLInputElement]', 'formAction:[t.HTMLButtonElement,t.HTMLInputElement]')
		.replace('return["src","data","href","action","formaction"].includes(t)?(0,l.v2)(r.get.call(this),e.context):r.get.call(this)', `
			if (t === "srcset") return this.getAttribute(t) ?? "";
			if (t === "formAction" && !r?.get) return new URL(this.getAttribute("formaction") || e.url.href, e.meta.base).href;
			const value = r.get.call(this);
			return ["src","poster","data","href","action","formAction"].includes(t) ? readUrl(value) : value;
		`)
		.replace('e.Trap("HTMLImageElement.prototype.currentSrc",',
			'e.Trap("HTMLMediaElement.prototype.currentSrc",{get(ctx){return readUrl(ctx.get())}}),e.Trap("HTMLImageElement.prototype.currentSrc",')
		// A feed clears src when recycling an element. Resolving the empty
		// candidate against the base would fetch the page itself as a video.
		.replace('fn:(e,t,r)=>e.startsWith("blob:")?', 'fn:(e,t,r)=>e===""?"":String(e).startsWith("blob:")?');
}

// Discord's startup scripts look themselves up by URL substring. The native
// selector sees a Base32 URL, not the original src saved by the HTML rewriter.
// Keep the native match as well for elements without a saved attribute.
function patchResourceSelectors(source: string): string {
	const selector = String.raw`const selector = (0,n.Qf)(e.args[0]);
		if (/^(?:script\[src|link\[href)[*^$]?=(?:"[^"\\]*"|'[^'\\]*')\]$/i.test(selector)) {
			e.args[0] = selector + "," + selector.replace("[", "[scramjet-attr-");
			return;
		}`;
	return source.replace('e.args[0]=(0,n.Qf)(e.args[0]).replace(/((?:^|',
		() => `${selector}e.args[0]=selector.replace(/((?:^|`);
}

function patchDocumentNavigation(source: string): string {
	// A nested srcdoc (used by Duck.ai) has location.origin === "null".
	// Inherit the embedding document's metadata, without changing location
	// itself or looking outside this proxied frame tree.
	const inheritedOrigin = `get origin() {
		const url = r.url;
		if (url.href === "about:srcdoc" || url.href === "about:blank") {
			try {
				const parent = r.global.parent;
				const owner = parent !== r.global && parent[n.p];
				if (owner && owner.context.prefix.href === r.context.prefix.href) return owner.meta.origin;
			} catch {}
		}
		return url;
	}`;
	return source
		.replace('get origin(){return r.url},get base()', `${inheritedOrigin},get base()`)
		// DuckDuckGo can put scripts after </html>. Only nodes BEFORE the
		// document element can run before head. Prepending scripts before the
		// doctype instead puts an otherwise standards-mode page in quirks mode.
		.replace('if(e.type!==i.vw||"html"!==e.name)return!0;else b=e;',
			'if(e.type!==i.vw||"html"!==e.name)return!0;else{b=e;break}')
		// A srcdoc fragment need not have an explicit html or head. Inject
		// before its first element without moving a leading doctype behind JS.
		.replace('E?(m.warn(`detected quirky document structure parsing @ ${r.origin.href}!`),x.root.children.unshift(...e))', `E?(()=>{
			const nodes = x.root.children;
			let index = 0;
			while (index < nodes.length && (nodes[index].type === i.WL || nodes[index].type === i.Mw ||
				(nodes[index].type === i.EY && !nodes[index].data.trim()))) index++;
			nodes.splice(index, 0, ...e);
		})()`)
		// GET form fields are outside the encoded action. Keep ordered pairs
		// (including repeats) for the canonical redirect, and don't log prompts.
		.replace('let t={},r={};for(let[i,n]of[...e.entries()]){let e=A[i];e?t[e]=n:(s.warn(`extraneous query parameter ${i}=${n}. Assuming <form> element`),r[i]=n)}', `
			const t = {}, r = [];
			for (const [key, value] of e.entries()) {
				if (Object.hasOwn(A, key)) t[A[key]] = value;
				else r.push([key, value]);
			}`)
		// A browser GET submission *replaces* the entire outer query,
		// including $io. Preserve legacy merged URLs that still carry metadata.
		.replace('let h=(0,i.BR)(c).length>0;', `
			const formGet = e.method === 'GET' && !Object.keys(l).length &&
				(e.rawDestination === 'iframe' || e.rawDestination === 'document') &&
				(c.length > 0 || e.rawUrl.href.split('#')[0].endsWith('?'));
			let h=c.length>0 || formGet;`)
		.replace('for(let[e,t]of(0,i.nJ)(c))u.searchParams.set(e,t);', `
			if (formGet) u.search = '';
			for (const [key] of c) u.searchParams.delete(key);
			for (const [key, value] of c) u.searchParams.append(key, value);`);
}

// The upstream split treats commas in Cloudflare image URLs as candidate separators.
const srcsetRewriter = String.raw`function x(e,t,r) {
	const entries = [];
	let index = 0;
	while (index < e.length) {
		while (index < e.length && /[\s,]/.test(e[index])) index++;
		if (index >= e.length) break;
		const start = index;
		while (index < e.length && !/\s/.test(e[index])) index++;
		let url = e.slice(start, index);
		const ended = url.endsWith(",");
		while (url.endsWith(",")) url = url.slice(0, -1);
		if (!url) continue;
		const descriptors = [];
		let candidateEnded = ended;
		while (index < e.length && !candidateEnded) {
			while (index < e.length && /\s/.test(e[index])) index++;
			if (index >= e.length) break;
			if (e[index] === ",") {
				index++;
				candidateEnded = true;
				break;
			}
			const descriptorStart = index;
			while (index < e.length && e[index] !== ",") index++;
			const descriptor = e.slice(descriptorStart, index).trim();
			if (descriptor) descriptors.push(descriptor);
			if (e[index] === ",") {
				index++;
				candidateEnded = true;
			}
		}
		const rewritten = (0, a.Oy)(url, t, r);
		entries.push(descriptors.length ? rewritten + " " + descriptors.join(" ") : rewritten);
	}
	return entries.join(", ");
}`;

export function limitRewriterMemory(source: string): string {
	if (createHash('sha256').update(source).digest('hex') !== BUNDLE_SHA256) {
		throw new Error('Unexpected scramjet.js: review the rewriter memory patch before upgrading');
	}

	// In the pool module (3430), `this` is the bundle's factory table and `r`
	// is its require function. Run the wasm-bindgen factory (5469) uncached:
	// each instance needs its own views, Rewriter class and finalizer registry.
	// Otherwise an old wrapper's finalizer can free a pointer in the new heap.
	const lifecycle = `
		const createBindings = this[5469];
		let compiled, runtime;
		function instantiate() {
			const bindings = {};
			createBindings({}, bindings, r);
			const { memory } = bindings.QR({ module: compiled });
			return { memory, Rewriter: bindings.LW };
		}
		function releaseOnce(box, pool) {
			return (failed = false) => {
				if (!box) return;
				box.inUse = false;
				if (failed) pool.splice(pool.indexOf(box), 1);
				box = null;
				if (runtime.memory.buffer.byteLength <= 64 * 1024 * 1024 || pool.some(item => item.inUse)) return;
				pool.length = 0;
				runtime = null;
				try {
					runtime = instantiate();
				} catch {
					// Keep the completed rewrite and retry on the next checkout.
				}
			};
		}
	`;

	// Both string and byte rewrites release their box in finally. Include flag
	// resolution in that block so a throwing site rule can't strand a busy box.
	const flags = 'for(let e of(0,o.BR)(r.config.flags))h[e]=(0,i.U5)(e,r,a.base);';
	// Scramjet ships inline-regex flags in its CSS matcher. Node 22 cannot
	// parse that syntax while validating this browser bundle during static CI.
	// Spell the CSS-token case match in standard ECMAScript regex syntax so the
	// runtime and Node 22 agree on case-insensitive `url(...)` matching.
	return patchSiteCompatibility(patchDocumentNavigation(patchResourceSelectors(patchMediaElements(source))))
		.replaceAll('(?i:url)', '[uU][rR][lL]')
		.replace('function x(e,t,r){return e.split(/ .*,/).map(e=>e.trim()).map(e=>{let[i,...n]=e.split(/\\s+/),o=(0,a.Oy)(i.trim(),t,r);return n.length>0?`${o} ${n.join(" ")}`:o}).join(", ")}', srcsetRewriter)
		.replace('var n=r(5469),o=r(4e3)', `${lifecycle}var o=r(4e3)`)
		.replace('(0,n.QR)({module:new WebAssembly.Module(i)});',
			'compiled ??= new WebAssembly.Module(i);runtime ??= instantiate();')
		.replace('rewriter:new n.LW', 'rewriter:new runtime.Rewriter')
		.replace('[r.rewriter,()=>r.inUse=!1]', '[r.rewriter,releaseOnce(r,c)]')
		.replace(`${flags}try{`, `try{${flags}`)
		// A failed module URL leaves the Wasm box in "Already rewriting"
		// state. Retire only that box, or every subsequent chunk fails open.
		.replace('finally{c()}', 'catch(error){c(true);throw error}finally{c()}');
}
