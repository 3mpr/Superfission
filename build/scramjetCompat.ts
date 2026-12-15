// Applied only to the SHA-checked Scramjet 2.1.0 bundle by scramjetMemory.ts.
// Keep fixes in the rewriter, before the page's first script runs, so they
// also apply to nested frames and dynamically created elements.

function patchScriptText(source: string): string {
	return source
		// The JS parser handles legacy HTML comments. A blanket removal also
		// erases Svelte's literal "<!---->" hydration anchors inside strings.
		.replace(String.raw`n=n.replace(/<!--[\s\S]*?-->/g,""),`, '')
		// Readback only needs the HTML parser if there are saved attributes
		// to restore. Keep the browser's own escaping for untouched text and
		// SVG (notably ▼, which the foreign-content serializer re-encodes).
		.replace('function C(e,t){let r=new o.DV',
			'function C(e,t){if(!e.includes("scramjet-attr-"))return e;let r=new o.DV')
		.replace('let i;if(null===r)return;let l=(0,n.Qf)(r)',
			'let i;if(null===r)r="";if(["noscript","xmp"].includes(t.this.localName))return t.set(r);let l=(0,n.Qf)(r)')
		.replaceAll('let r=(0,n.Qf)(t);return e.set(w(e.this,r))',
			'let r=t===null?"":(0,n.Qf)(t);return e.set(w(e.this,r))')
		// Script sources are saved as base64 of UTF-8, not Latin-1. Use the
		// original input for innerHTML, just as the textContent hook does.
		.replace('(()=>{let e,t,r;', `(()=>{
			function scriptSource(bytes) {
				return new TextDecoder('utf-8', { ignoreBOM: true }).decode(Uint8Array.from(bytes, c => c.charCodeAt(0)));
			}
			let e,t,r;`)
		.replace('return r?(0,n.lw)(r):t.get()', 'return r?scriptSource((0,n.lw)(r)):t.get()')
		.replace('return i?(0,n.lw)(i):r', 'return i?scriptSource((0,n.lw)(i)):r')
		.replace('))),s}return e.box.instanceof(t,"HTMLStyleElement")?', `))),s}
			if (e.box.instanceof(t,"HTMLScriptElement")) e.natives.call("Element.prototype.removeAttribute",t,"scramjet-attr-script-source-src");
			return e.box.instanceof(t,"HTMLStyleElement")?`)
		.replace('data=(0,d.lw)(t.attribs[e]));continue', 'data=scriptSource((0,d.lw)(t.attribs[e])));delete t.attribs[e];continue')
		// Engines that inherit the Node getter don't have a script-specific
		// descriptor to trap. Leave them on the existing Node hook.
		.replace('["Node.prototype.textContent","HTMLScriptElement.prototype.textContent"]',
			'Object.hasOwn(t.HTMLScriptElement.prototype,"textContent") ? ["Node.prototype.textContent","HTMLScriptElement.prototype.textContent"] : "Node.prototype.textContent"')
		.replace('(0,o.i)((0,n.vh)(i)));else if(e.box.instanceof(t.this,"HTMLStyleElement"))', `
			(0,o.i)((0,n.vh)(l)));
			else if(e.box.instanceof(t.this,"HTMLScriptElement")) {
				// JSON and other data blocks are raw text, not HTML fragments.
				e.natives.call("Element.prototype.removeAttribute",t.this,"scramjet-attr-script-source-src");
				i=l;
			} else if(e.box.instanceof(t.this,"HTMLStyleElement"))`)
		// Missing and Symbol handlers must reach the browser's Web IDL
		// validation. Legitimate string timers still go through rewriteJs.
		.replace('if("function"!=typeof t.args[0]){let r=(0,n.Qf)(t.args[0]);t.args[0]=(0,i.o)',
			'if(t.args.length && typeof t.args[0]!=="symbol" && typeof t.args[0]!=="function"){let r=(0,n.Qf)(t.args[0]);t.args[0]=(0,i.o)');
}

function patchStyleUpdates(source: string): string {
	// The Google Apps menu builds url('...') from adjacent Text nodes and
	// replaces just the middle node. Don't reinterpret non-style text as CSS.
	const styleText = String.raw`
		const styleValues = new WeakMap();
		e.Trap("CharacterData.prototype.data", {
			set(ctx, value) {
				const node = ctx.this;
				styleValues.delete(node);
				if (node.nodeType !== 3 || node.parentElement?.localName !== "style" || typeof value !== "string" ||
					!value || value.startsWith(e.context.prefix.href)) return ctx.set(value);
				// The hook's receiver is shared: don't re-enter the data getter.
				const before = node.previousSibling?.nodeValue || "";
				const after = node.nextSibling?.nodeValue || "";
				// The closing text node may be inserted only after this write.
				const splitUrl = /url\(\s*["']?$/i.test(before) && (!after || /^["']?\s*\)/.test(after));
				const rewritten = splitUrl ? e.rewriteUrl(value) : (0,s.s)(value,e.context,e.meta);
				if (rewritten !== value) styleValues.set(node, { value, rewritten });
				ctx.set(rewritten);
			},
			get(ctx) {
				const value = ctx.get(), saved = styleValues.get(ctx.this);
				return saved && value === saved.rewritten ? saved.value : value;
			}
		});`;
	// Module 8114 resolves all CSSOM edits against the document. For linked
	// sheets the base belongs to the sheet, not the page that imported it.
	const styleBase = `function cssMeta(target) {
		const sheet = target.parentRule?.parentStyleSheet ?? target.parentStyleSheet ?? target;
		if (!sheet.href) return e.meta;
		const href = e.unrewriteUrl(sheet.href);
		return /^https?:/.test(href) ? { ...e.meta, base: new URL(href) } : e.meta;
	}`;
	return source
		.replace(',e.Trap("Element.prototype.innerHTML",', () => ';' + styleText + 'e.Trap("Element.prototype.innerHTML",')
		.replace(/e\.Proxy\("CSSStyleDeclaration\.prototype\.setProperty".*?(?=e\.Proxy\("CSSStyleValue\.parse")/,
			css => styleBase + css.replaceAll('e.context,e.meta)', 'e.context,cssMeta(t.this))'));
}

function patchModules(source: string): string {
	// The static-import Wasm binding uses the module's URL for both base
	// and initiator. Dynamic imports and modulepreload use the document as
	// initiator. Distinct $io values make the browser evaluate a CDN chunk
	// twice. Override only the origin binding for this synchronous rewrite;
	// leave relative resolution and import.meta.url based on the script.
	const scope = `let moduleOrigin;
		class w {
			withOrigin(origin, rewrite) {
				const previous = moduleOrigin;
				moduleOrigin = origin;
				try { return rewrite(); } finally { moduleOrigin = previous; }
			}
			__destroy_into_raw(){`;
	// Setting src before type (or href before rel) is common in loaders.
	// Reprocess the saved original, never the already-encoded property.
	const lateAttributes = `
		function refreshModule(node, key) {
			if (node.isConnected) return;
			const attr = key === 'type' && node.localName === 'script' ? 'src' :
				key === 'rel' && node.localName === 'link' ? 'href' : null;
			if (!attr) return;
			const saved = e.natives.call('Element.prototype.getAttribute', node, 'scramjet-attr-' + attr);
			if (saved !== null) node.setAttribute(attr, saved);
		}
		for (const [prop, key] of [['HTMLScriptElement.prototype.type','type'], ['HTMLLinkElement.prototype.rel','rel']]) {
			e.Trap(prop, {set(ctx, value) { ctx.set(value); refreshModule(ctx.this, key); }});
		}`;
	return source
		.replace('s.url,e.context,r.meta,r.isModule);return(0,i.U5)',
			's.url,e.context,{...r.meta,moduleOrigin:r.clientUrl?.origin ?? r.fetchInitiatorOrigin},r.isModule);return(0,i.U5)')
		.replace('class w{__destroy_into_raw(){', scope)
		.replace('let r=u(t.origin,i.__wbindgen_malloc', 'let r=u(moduleOrigin ?? t.origin,i.__wbindgen_malloc')
		.replace('n="string"==typeof e?l.rewrite_js(',
			'n=l.withOrigin(A ? (a.moduleOrigin ?? a.origin.origin) : undefined,()=>"string"==typeof e?l.rewrite_js(')
		.replace('t||"(unknown)",A),(0,i.U5)("rewriterLogs"', 't||"(unknown)",A)),(0,i.U5)("rewriterLogs"')
		// Wasm encodes module fragments inside the URL rather than after it.
		.replace('let l=t.interface.codecEncode(A.hash.slice(1));A.hash="";',
			'let l=s?.isModule ? "" : t.interface.codecEncode(A.hash.slice(1));if(!s?.isModule)A.hash="";')
		.replace(',e.Proxy("Element.prototype.setAttribute",', () => ';' + lateAttributes + 'e.Proxy("Element.prototype.setAttribute",')
		.replace('s=t.this.tagName.toLowerCase();null!=o&&', `s=t.this.tagName.toLowerCase();
			if ((s==='script' && String(r).toLowerCase()==='type') || (s==='link' && String(r).toLowerCase()==='rel')) {
				t.call(); refreshModule(t.this,String(r).toLowerCase()); return t.return(undefined);
			}
			null!=o&&`);
}

function patchWorkerUrls(source: string): string {
	// Keep the normal worker route and inform the bootstrap whether the
	// script needs module imports or importScripts. Metadata stays private.
	return source
		// Avoid a second importScripts after Firefox has installed the client
		// hooks. This is the built-in unencapsulated path, still rewritten.
		.replace('(0,i.U5)("encapsulateWorkers",r,a.origin)',
			'(A || !/Firefox\\//.test(globalThis.navigator?.userAgent)) && (0,i.U5)("encapsulateWorkers",r,a.origin)')
		.replace('if((0,o.Yl)(e,"blob:"))return t.prefix.href+e;', `if((0,o.Yl)(e,"blob:")) {
			if (s?.destination !== 'worker' && s?.destination !== 'sharedworker') return t.prefix.href+e;
			const url = new o.xP(t.prefix.href+e);
			url.searchParams.set(n.QP.destination, s.destination);
			if (s.isModule) url.searchParams.set(n.QP.isModule, 'module');
			return url.href;
		}`)
		.replace('if((0,o.Yl)(e,t.prefix.href+"blob:"))return e.substring(t.prefix.href.length);', `if((0,o.Yl)(e,t.prefix.href+"blob:")) {
			const url = new o.xP(e);
			if (url.searchParams.has(n.QP.destination)) {
				url.searchParams.delete(n.QP.destination);
				url.searchParams.delete(n.QP.isModule);
			}
			return url.href.substring(t.prefix.href.length);
		}`);
}

function patchWindowMessages(source: string): string {
	// Module 6771 infers the sender's realm from the payload or transfer
	// list. A string has neither, so a bound call appears to come from the
	// recipient. Supply an empty *caller-realm* list and check the virtual
	// target before handing off to Scramjet's native message envelope.
	return source.replace('value:function(e){return e&&"function"==typeof e.postMessage?{postMessage:e.postMessage.bind(e)}:e}', `
		value:function(target) {
			if (!target || typeof target.postMessage !== 'function') return target;
			const send = target.postMessage.bind(target);
			let recipient;
			try { if (target === target.window) recipient = target[n.p]; } catch {}
			if (!recipient || recipient.context.prefix.href !== e.context.prefix.href) return {postMessage:send};
			return {postMessage(message, options, transfer) {
				const dictionary = options !== null && typeof options === 'object';
				const origin = (dictionary ? options.targetOrigin : options) ?? '/';
				if (origin !== '*') {
					let expected;
					try { expected = origin === '/' ? e.meta.origin.origin : new URL(origin).origin; }
					catch { throw new DOMException('Invalid target origin', 'SyntaxError'); }
					if (expected === 'null' || recipient.meta.origin.origin !== expected) return;
				}
				return send(message, '*', (dictionary ? options.transfer : transfer) ?? []);
			}};
		}`);
}

function patchLinkTargets(source: string): string {
	// At the root of a virtual tab, _top and _parent mean this very frame.
	// A frame name is not equivalent: pages can change window.name, after
	// which following a result addressed to the old name opens a new tab.
	return source
		.replace('get topFrameName(){if(!c.iswindow)', `get isTabRoot(){
			try { return r.global.parent === r.global || !r.global.parent[n.p]; }
			catch { return false; }
		},get topFrameName(){if(!c.iswindow)`)
		.replace('fn:(e,t,r)=>"_top"===e||"_unfencedTop"===e?r.topFrameName:"_parent"===e?r.parentFrameName:e,target:["a","base"]', `
			fn:(value, context, meta)=>{
				const key = String(value).toLowerCase();
				if (key !== '_top' && key !== '_unfencedtop' && key !== '_parent') return value;
				if (meta.isTabRoot) return '_self';
				return (key === '_parent' ? meta.parentFrameName : meta.topFrameName) || '_self';
			},target:['a','base','area','form'],formtarget:['button','input']`)
		.replace('function f(e,t){function readUrl', `function f(e,t){
			for (const [name, property] of [
				['HTMLAnchorElement','target'], ['HTMLAreaElement','target'], ['HTMLBaseElement','target'],
				['HTMLFormElement','target'], ['HTMLButtonElement','formTarget'], ['HTMLInputElement','formTarget']
			]) {
				const attr = property.toLowerCase();
				e.Trap(name + '.prototype.' + property, {
					get(ctx) { return ctx.this.getAttribute(attr) ?? ''; },
					set(ctx, value) { ctx.this.setAttribute(attr, value); }
				});
			}
			function readUrl`);
}

export function patchSiteCompatibility(source: string): string {
	return [patchScriptText, patchStyleUpdates, patchModules, patchWorkerUrls, patchWindowMessages, patchLinkTargets]
		.reduce((js, patch) => patch(js), source);
}
