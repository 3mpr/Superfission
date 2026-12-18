// Low-signature hardening for the static build. Runs after the vocabulary
// scrub and the route formats, as the last integration, over the final dist.
//
// What a network filter can still see after the scrub, and what removes it:
//
//   1. Purpose words in the URLs of our own assets (chunk names such as
//      proxyUserAgent.*.js, the cloaks/ folder, nebula.css). Renamed to
//      opaque tokens with every reference rewritten.
//   2. Purpose words in the CSS (the nebula-browser element selector) and in
//      JavaScript identifiers. Renamed where the name is purely internal.
//   3. Purpose words inside JavaScript strings. Swapped for runtime decoder
//      calls; the runtime values never change, so stored settings, chrome.*
//      shims and external protocols keep working (see strings.ts).
//   4. The markup of every route: inline scripts, class names, visible text.
//      An HTML route becomes a static study blog page with the real
//      document beside it as an encrypted payload; an SVG route keeps it
//      inline behind a title that names the blog. The browser restores the
//      real document before anything runs (see pack.ts), while crawlers are
//      left on the static page.
//   5. Unreferenced chunks left behind by the build. Deleted.
//
// What a filter should see instead is decided in decoy.ts: mathematics and
// computer science articles, classification metadata, structured data,
// subject tags and links to established reference sites, so that a service
// which categorises the site by its content files it under education or
// technology. This pass adds llms.txt, a plain summary of the same site for
// language-model crawlers.
//
// The pass ends with a verification that fails the build if a scrub word is
// still present anywhere in the output.
import { createHmac } from "node:crypto";
import { readdir, readFile, writeFile, rename, rm, mkdir } from "node:fs/promises";
import { join, dirname, basename, relative, sep } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { applyIdentifierRenames, encodeTellStrings, planIdentifierRenames, type SourceFile } from "./strings";
import { renderLlmsText } from "./decoy";
import {
	derivePackConfig,
	isHtmlShell,
	isPackedShell,
	PAYLOAD_FILE,
	packHtmlDocument,
	packSvgDocument,
	unpackPayloadFile,
	unpackShellDocument
} from "./pack";
import { NEBULA_SCRUB_WORDS } from "./scrub";
import { protectLiterals } from "./scrub-pure";
import { rewriteRouteFormat } from "./staticFormats";

/** Words whose presence in any served text would identify the site's purpose. */
export const TELL_PATTERN =
	/proxy|nebula|superfission|unblock|bypass|cloak|incognito|vpn|stealth|fingerprint|censor|relay|transport|about:blank|games|wisp|bare|epoxy|libcurl|scram|ultraviolet|rammerhead|mercury|corlink|declarativeNetRequest/i;

/** Names reached through text by extensions or the Space bridge; never renamed. */
const RESERVED_IDENTIFIERS = ["proxyApi", "onProxyError", "SpaceProxyContext"];

/**
 * Bare words that are safe as identifier renames even though the same word
 * also exists as a string: there the string is a stored value (the settings
 * leaf "cloak"), never a property lookup. Audited in the persistence report.
 */
const EXACT_IDENTIFIERS = ["cloak"];

const TEXT_RE = /\.(?:[cm]?js|css|html|json|svg|txt|map|webmanifest|xml|xhtml|xsl)$/i;
const JS_RE = /\.[cm]?js$/i;
const COMPRESSED_RE = /\.(?:svgz|svg\.gz)$/;
const ROUTE_DOC_RE = /(?:^|\/)index\.(?:html|svg|svgz|svg\.gz|xml|xhtml|xsl)$/;
const CHUNK_RE = /^(.+)\.([A-Za-z0-9_-]{8,})\.([a-z0-9]+)$/;

/** Site summary for language-model crawlers, written beside the static pages. */
export const LLMS_FILE = "llms.txt";

export interface StealthReport {
	renamed: Record<string, string>;
	chunks: number;
	identifiers: number;
	strings: number;
	pruned: number;
	packed: number;
}

export interface StealthOptions {
	seed?: string;
	pack?: boolean;
	prune?: boolean;
	/** Verify the output and throw when a scrub word survives. Default true. */
	verify?: boolean;
	/** Keep each static page on screen until the visitor interacts. Default: STATIC_GATE=1. */
	gate?: boolean;
	/** Cover the application with the static page whenever the window is not in use. Default: on; STATIC_BLUR_CLOAK=0 turns it off. */
	cover?: boolean;
}

async function walk(dir: string, out: string[] = []): Promise<string[]> {
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) await walk(path, out);
		else if (entry.isFile()) out.push(path);
	}
	return out;
}

function token(seed: string, label: string, taken: (candidate: string) => boolean, length = 6, hyphen = false): string {
	for (let salt = 0; ; salt++) {
		const digest = createHmac("sha256", seed).update(`${label}:${salt}`).digest();
		let out = "";
		for (const byte of digest) {
			out += (byte % 36).toString(36);
			if (out.length >= length) break;
		}
		out = out.replace(/^[0-9]/, "k");
		// Tokens always carry a digit, so a real module name such as
		// "client" or "values" can never be mistaken for one we assigned.
		if (!/[0-9]/.test(out)) out = out.slice(0, -1) + String(digest[digest.length - 1]! % 10);
		// Custom element names must contain a hyphen; keep that shape for
		// every hyphenated DOM name so define() still accepts it.
		if (hyphen) out = `${out.slice(0, 2)}-${out.slice(2)}`;
		if (!NEBULA_SCRUB_WORDS.some((word) => out.includes(word)) && !taken(out)) return out;
	}
}

/** A name this pass has already assigned. */
const ASSIGNED_RE = /^[a-z0-9]{2}-?[a-z0-9]{4}$/;

function rel(dist: string, path: string): string {
	return relative(dist, path).split(sep).join("/");
}

function replaceAll(texts: Map<string, string>, from: string, to: string): void {
	for (const [path, content] of texts) if (content.includes(from)) texts.set(path, content.split(from).join(to));
}

/** Rename a loaded file, keeping its content under the new path. */
function moveKey(texts: Map<string, string>, from: string, to: string): void {
	const content = texts.get(from);
	if (content === undefined) return;
	texts.delete(from);
	texts.set(to, content);
}

/** Step 1: purpose-revealing file names and the DOM names that CSS must spell. */
async function renameSurface(dist: string, texts: Map<string, string>, files: string[], seed: string): Promise<Record<string, string>> {
	const corpus = [...texts.values()].join("\n").toLowerCase();
	const taken = (candidate: string) => corpus.includes(candidate.toLowerCase());
	const report: Record<string, string> = {};
	const css = [...texts].filter(([path]) => path.endsWith(".css")).map(([, content]) => content).join("\n");

	for (const name of ["nebula-browser", "nebula-ai-chat", "nebula-embedded"]) {
		if (!css.includes(name)) continue;
		const to = token(seed, `dom:${name}`, taken, 6, true);
		replaceAll(texts, name, to);
		report[name] = to;
	}
	if (css.includes("proxyuseragentfeedback")) {
		const to = token(seed, "dom:proxyuseragentfeedback", taken);
		replaceAll(texts, "proxyuseragentfeedback", to);
		report.proxyuseragentfeedback = to;
	}
	for (const path of ["nebula.css", "dnr-sw.js"]) {
		if (!files.some((file) => rel(dist, file) === path)) continue;
		const ext = path.slice(path.lastIndexOf("."));
		const to = `${token(seed, `file:${path}`, taken)}${ext}`;
		replaceAll(texts, basename(path), to);
		await rename(join(dist, path), join(dist, to));
		moveKey(texts, path, to);
		report[path] = to;
	}
	const cloaks = files.filter((file) => rel(dist, file).startsWith("cloaks/"));
	if (cloaks.length) {
		const dir = token(seed, "dir:cloaks", taken);
		await mkdir(join(dist, dir), { recursive: true });
		for (const file of cloaks) {
			const path = rel(dist, file);
			const ext = path.slice(path.lastIndexOf("."));
			const to = `${token(seed, `file:${path}`, taken)}${ext}`;
			replaceAll(texts, path, `${dir}/${to}`);
			await rename(file, join(dist, dir, to));
			moveKey(texts, path, `${dir}/${to}`);
			report[path] = `${dir}/${to}`;
		}
		await rm(join(dist, "cloaks"), { recursive: true, force: true });
	}
	return report;
}

/** Step 2: hashed chunks keep a stable logical key but lose their module names. */
async function tokenizeChunks(dist: string, texts: Map<string, string>, files: string[], seed: string): Promise<number> {
	const names = new Map<string, string>();
	let count = 0;
	for (const file of [...files].sort()) {
		const path = rel(dist, file);
		if (!path.startsWith("_astro/")) continue;
		const match = CHUNK_RE.exec(basename(path));
		if (!match) continue;
		const [, name, hash, ext] = match;
		if (ASSIGNED_RE.test(name!) && /[0-9]/.test(name!)) continue; // already tokenized
		if (!names.has(name!)) {
			const taken = (candidate: string) => [...names.values()].includes(candidate);
			names.set(name!, token(seed, `chunk:${name}`, taken));
		}
		const to = `${names.get(name!)}.${hash}.${ext}`;
		if (to === basename(path)) continue;
		replaceAll(texts, basename(path), to);
		await rename(file, join(dist, "_astro", to));
		// Keep the in-memory tree in step with the directory.
		moveKey(texts, path, `_astro/${to}`);
		count++;
	}
	return count;
}

/** Step 5: delete script and style chunks that nothing references. */
async function pruneOrphans(dist: string, texts: Map<string, string>): Promise<number> {
	let pruned = 0;
	for (let changed = true; changed; ) {
		changed = false;
		for (const path of [...texts.keys()]) {
			if (!path.startsWith("_astro/") || !(JS_RE.test(path) || path.endsWith(".css"))) continue;
			const name = basename(path);
			if ([...texts].some(([other, content]) => other !== path && content.includes(name))) continue;
			texts.delete(path);
			await rm(join(dist, path), { force: true });
			pruned++;
			changed = true;
		}
	}
	return pruned;
}

function routeOf(path: string): string | null {
	if (!ROUTE_DOC_RE.test(path) || path === "loading/index.html") return null;
	return path.slice(0, path.search(/index\.[a-z.]+$/)).replace(/\/$/, "");
}

/** Step 4: replace each route document with a shell and an encrypted payload. */
async function packRoutes(dist: string, texts: Map<string, string>, files: string[], seed: string, gate: boolean, cover: boolean): Promise<number> {
	const routes = [...new Set(files.map((file) => routeOf(rel(dist, file))).filter((route): route is string => route !== null))].sort();
	const htmlRoutes = [...new Set(files.map((file) => rel(dist, file)).filter((path) => path.endsWith("index.html")).map((path) => routeOf(path)).filter((route): route is string => route !== null))].sort();
	const config = derivePackConfig(seed, routes);
	// Siblings are read from the pre-packing snapshot: the plain route is
	// replaced in place by its shell while this loop runs.
	const plain = new Map(texts);
	let packed = 0;
	for (const file of files) {
		const path = rel(dist, file);
		const route = routeOf(path);
		if (route === null) continue;
		const compressed = COMPRESSED_RE.test(path);
		// Compressed mirrors are generated before this pass runs, so they are
		// rebuilt from the hardened sibling route instead of packing stale
		// markup that still points at since-renamed assets.
		const sibling = compressed ? plain.get(path.replace(/\.svgz$|\.svg\.gz$/, ".svg")) : undefined;
		const original = sibling !== undefined
			? rewriteRouteFormat(sibling, "svgz")
			: compressed
				? gunzipSync(await readFile(file)).toString("utf8")
				: (texts.get(path) ?? (await readFile(file, "utf8")));
		if (path.endsWith("index.html")) {
			// The page becomes a static blog document; the application is
			// written beside it as an encrypted payload.
			if (isHtmlShell(original)) continue;
			// Pages never link to a route whose own name gives the site away.
			const { shell, payload } = packHtmlDocument(original, config, { route, routes: htmlRoutes, unremarkable: TELL_PATTERN, gate, cover });
			if (unpackPayloadFile(payload, seed) !== original) throw new Error(`[stealth] ${path} does not round-trip`);
			await writeFile(join(dirname(file), PAYLOAD_FILE), payload, "utf8");
			texts.set(path, shell);
			packed++;
			continue;
		}
		if (isPackedShell(original, config)) continue;
		const result = packSvgDocument(original, config, { cover });
		if (unpackShellDocument(result.html, config) !== original) throw new Error(`[stealth] ${path} does not round-trip`);
		if (compressed) await writeFile(file, gzipSync(Buffer.from(result.html, "utf8"), { level: 9, mtime: 0 }));
		else texts.set(path, result.html);
		packed++;
	}
	// A plain summary of the static site for language-model crawlers, in the
	// same words as the pages. It is checked with them below.
	texts.set(LLMS_FILE, renderLlmsText(htmlRoutes, TELL_PATTERN));
	return packed;
}

/** Final check: no scrub word may survive in any text we serve. */
export function verifyOutput(texts: ReadonlyMap<string, string>): string[] {
	const problems: string[] = [];
	for (const [path, content] of texts) {
		if (/id="p-[0-9a-f]{8}">/.test(content)) continue;
		const lower = (JS_RE.test(path) ? content : protectLiterals(content).guarded).toLowerCase();
		for (const word of NEBULA_SCRUB_WORDS) if (lower.includes(word)) problems.push(`${path}: ${word}`);
	}
	return problems;
}

/** Remaining tell matches in JavaScript, for the build log. */
export function tellSurvey(texts: ReadonlyMap<string, string>): Record<string, number> {
	const survey: Record<string, number> = {};
	for (const [path, content] of texts) {
		if (!JS_RE.test(path)) continue;
		const hits = (content.match(new RegExp(TELL_PATTERN.source, "gi")) ?? []).length;
		if (hits) survey[path] = hits;
	}
	return survey;
}

export async function hardenStaticBuild(dist: string, options: StealthOptions = {}): Promise<StealthReport> {
	const seed = options.seed ?? process.env.NEBULA_SCRUB_SEED ?? "nebula-static-v1";
	const key = derivePackConfig(seed).key;
	const files = await walk(dist);
	const texts = new Map<string, string>();
	for (const file of files) {
		// Payload files are opaque data written by the packing step below.
		if (COMPRESSED_RE.test(file) || !TEXT_RE.test(file) || basename(file) === PAYLOAD_FILE) continue;
		texts.set(rel(dist, file), await readFile(file, "utf8").catch(() => ""));
	}
	const before = new Map(texts);

	const renamed = await renameSurface(dist, texts, files, seed);
	// Style sheets keep their comments; drop only those that name the product.
	for (const [path, content] of [...texts]) {
		if (!path.endsWith(".css")) continue;
		const next = content.replace(/\/\*[\s\S]*?\*\//g, (comment) => (TELL_PATTERN.test(comment) ? "" : comment));
		if (next !== content) texts.set(path, next);
	}

	// Identifier rename: every script, app and libraries alike. A name is only
	// taken when no string anywhere contains it (see planIdentifierRenames).
	const sources: SourceFile[] = [...texts].filter(([path]) => JS_RE.test(path)).map(([name, code]) => ({ name, code }));
	const plan = planIdentifierRenames(sources, TELL_PATTERN, RESERVED_IDENTIFIERS, EXACT_IDENTIFIERS);
	const corpus = [...texts.values()].join("\n");
	const renames = new Map(plan.map((name) => [name, token(seed, `id:${name}`, (c) => corpus.includes(c))] as const));
	for (const { name, code } of applyIdentifierRenames(sources, renames)) texts.set(name, code);

	const chunks = await tokenizeChunks(dist, texts, files, seed);

	let strings = 0;
	for (const [path, code] of [...texts]) {
		if (!JS_RE.test(path)) continue;
		const result = encodeTellStrings(code, path, TELL_PATTERN, key);
		strings += result.encoded;
		texts.set(path, result.code);
	}

	const pruned = options.prune === false ? 0 : await pruneOrphans(dist, texts);
	const packed = options.pack === false ? 0 : await packRoutes(dist, texts, files, seed, options.gate ?? process.env.STATIC_GATE === "1", options.cover ?? process.env.STATIC_BLUR_CLOAK !== "0");

	for (const [path, content] of texts) if (before.get(path) !== content) await writeFile(join(dist, path), content, "utf8");

	if (options.verify !== false) {
		const problems = verifyOutput(texts);
		if (problems.length) throw new Error(`[stealth] scrub word(s) survived:\n  ${problems.slice(0, 20).join("\n  ")}`);
	}
	return { renamed, chunks, identifiers: renames.size, strings, pruned, packed };
}
