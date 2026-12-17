// Runtime string decoding for the built JavaScript.
//
// Keyword scanners do not parse JavaScript: a tell inside a string literal
// counts exactly like one inside an identifier. This pass finds every string
// literal, template chunk and regular expression that spells a tell word and
// swaps it for a call to a tiny per-file decoder, so the file itself only ever
// contains opaque base64 while every runtime value stays byte-identical.
// Storage keys, DOM ids, event names and message types therefore keep working
// and nothing persisted by users has to migrate.
//
// TypeScript's own parser is used to walk the code (already a direct
// dependency), so the pass needs nothing new and works on every JavaScript
// file in the output, including the service workers copied from public/.
import ts from "typescript";
import { xorBase64 } from "./pack";

export interface EncodeResult {
	readonly code: string;
	/** Number of literals that were replaced. */
	readonly encoded: number;
	/** Literals that could not be replaced safely (with the reason). */
	readonly skipped: readonly string[];
}

interface Edit {
	start: number;
	end: number;
	text: string;
}

function isModuleSpecifier(node: ts.StringLiteral): boolean {
	const parent = node.parent;
	if (!parent) return false;
	if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) return parent.moduleSpecifier === node;
	return ts.isImportEqualsDeclaration(parent) || ts.isImportTypeNode(parent);
}

function isImportCallArgument(node: ts.StringLiteral): boolean {
	const parent = node.parent;
	return (
		!!parent &&
		ts.isCallExpression(parent) &&
		parent.expression.kind === ts.SyntaxKind.ImportKeyword &&
		parent.arguments[0] === node
	);
}

/** Positions where a literal is a name that cannot become an expression. */
function isFixedNamePosition(node: ts.StringLiteral): boolean {
	const parent = node.parent;
	if (!parent) return false;
	if (ts.isExpressionStatement(parent)) return true; // "use strict" and friends
	if (ts.isBindingElement(parent)) return parent.propertyName === node;
	if (ts.isGetAccessor(parent) || ts.isSetAccessor(parent) || ts.isMethodDeclaration(parent) || ts.isPropertyDeclaration(parent))
		return parent.name === node;
	return false;
}

function decoderName(code: string, fileName: string): string {
	// One decoder per file, named after the file so classic scripts that end
	// up sharing a global scope (the service worker) never collide.
	let hash = 0;
	for (let i = 0; i < fileName.length; i++) hash = (hash * 31 + fileName.charCodeAt(i)) >>> 0;
	const suffix = (hash % 1679616).toString(36).padStart(4, "0");
	const candidates = [`_$d${suffix}`, `_$$d${suffix}`, `_$e${suffix}`, `_$$e${suffix}`];
	for (const name of candidates) if (!code.includes(name)) return name;
	throw new Error(`[strings] no free decoder name in ${fileName}`);
}

const DECODER = (name: string, key: readonly number[]): string =>
	`function ${name}(s){var b=atob(s),u=new Uint8Array(b.length),i,k=${JSON.stringify(key)};` +
	`for(i=0;i<b.length;i++)u[i]=b.charCodeAt(i)^k[i%k.length];return new TextDecoder().decode(u)}`;

/** Offset just past a leading directive prologue ("use strict"), or 0. */
function directiveEnd(source: ts.SourceFile): number {
	let index = 0;
	while (
		index < source.statements.length &&
		ts.isExpressionStatement(source.statements[index]!) &&
		ts.isStringLiteral((source.statements[index] as ts.ExpressionStatement).expression)
	)
		index++;
	if (index === 0) return 0;
	const last = (source.statements[index - 1] as ts.ExpressionStatement).getEnd();
	const text = source.text;
	if (text[last] === "\n") return last + 1;
	if (text[last] === "\r" && text[last + 1] === "\n") return last + 2;
	return last;
}

function utf8RoundTrips(text: string): boolean {
	return Buffer.from(text, "utf8").toString("utf8") === text;
}

/**
 * Replace tell-bearing literals in `code` with decoder calls. The result is
 * re-parsed and rejected if it does not compile, so a mistake can never be
 * shipped silently.
 */
export function encodeTellStrings(
	code: string,
	fileName: string,
	tells: RegExp,
	key: readonly number[]
): EncodeResult {
	const source = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
	if (source.parseDiagnostics.length > 0) return { code, encoded: 0, skipped: [`${fileName}: parse error`] };

	const name = decoderName(code, fileName);
	const call = (text: string) => `${name}("${xorBase64(text, key)}")`;
	const edits: Edit[] = [];
	const skipped: string[] = [];
	const text = source.text;

	const literal = (node: ts.StringLiteral | ts.NoSubstitutionTemplateLiteral) => {
		if (!tells.test(node.text)) return;
		if (isModuleSpecifier(node) || isImportCallArgument(node)) return;
		const start = node.getStart(source);
		const end = node.getEnd();
		const parent = node.parent;
		// Large data blobs (embedded wasm and friends) only spell a tell by
		// chance; re-encoding them would bloat the file for no gain.
		if (isFixedNamePosition(node) || !utf8RoundTrips(node.text) || (node.text.length > 4096 && /^[A-Za-z0-9+/=\s]+$/.test(node.text))) {
			skipped.push(`${fileName}@${start}: ${JSON.stringify(node.text).slice(0, 48)}`);
			return;
		}
		const computed = !!parent && ts.isPropertyAssignment(parent) && parent.name === node;
		edits.push({ start, end, text: computed ? `[${call(node.text)}]` : call(node.text) });
	};

	const templatePart = (node: ts.TemplateHead | ts.TemplateMiddle | ts.TemplateTail) => {
		if (!tells.test(node.text) || !utf8RoundTrips(node.text)) return;
		const start = node.getStart(source);
		const end = node.getEnd();
		const tail = ts.isTemplateTail(node);
		const opens = ts.isTemplateHead(node) ? "`" : "}";
		const valid = text[start] === opens && text[end - 1] === (tail ? "`" : "{") && (tail || text[end - 2] === "$");
		if (!valid) {
			skipped.push(`${fileName}@${start}: template layout`);
			return;
		}
		edits.push({ start: start + 1, end: tail ? end - 1 : end - 2, text: `\${${call(node.text)}}` });
	};

	const regex = (node: ts.RegularExpressionLiteral) => {
		if (!tells.test(node.text) || !utf8RoundTrips(node.text)) return;
		const raw = node.getText(source);
		const lastSlash = raw.lastIndexOf("/");
		edits.push({
			start: node.getStart(source),
			end: node.getEnd(),
			text: `new RegExp(${call(raw.slice(1, lastSlash))},"${raw.slice(lastSlash + 1)}")`
		});
	};

	const visit = (node: ts.Node) => {
		if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) literal(node);
		else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) templatePart(node);
		else if (ts.isRegularExpressionLiteral(node)) regex(node);
		ts.forEachChild(node, visit);
	};
	visit(source);

	if (edits.length === 0) return { code, encoded: 0, skipped };
	edits.sort((a, b) => b.start - a.start);
	let out = code;
	const word = /[\w$]/;
	for (const edit of edits) {
		// Minifiers drop the space in `case"x"`; keep tokens apart when the
		// replacement starts or ends with an identifier character.
		const before = edit.start > 0 ? out[edit.start - 1]! : "";
		const after = out[edit.end] ?? "";
		const lead = word.test(before) && word.test(edit.text[0]!) ? " " : "";
		const tail = word.test(edit.text[edit.text.length - 1]!) && word.test(after) ? " " : "";
		out = out.slice(0, edit.start) + lead + edit.text + tail + out.slice(edit.end);
	}
	// Directives are never edited, so every edit sits at or after this offset.
	let insertAt = directiveEnd(source);
	if (insertAt === 0 && out.startsWith("#!")) insertAt = Math.max(0, out.indexOf("\n") + 1);
	out = out.slice(0, insertAt) + DECODER(name, key) + "\n" + out.slice(insertAt);

	const check = ts.createSourceFile(fileName, out, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
	if (check.parseDiagnostics.length > 0) {
		const first = check.parseDiagnostics[0]!;
		const at = first.start ?? 0;
		const where = process.env.NEBULA_SCRUB_DEBUG ? ` near ${JSON.stringify(out.slice(Math.max(0, at - 90), at + 40))}` : "";
		throw new Error(`[strings] ${fileName} no longer parses after encoding: ${ts.flattenDiagnosticMessageText(first.messageText, " ")}${where}`);
	}
	return { code: out, encoded: edits.length, skipped };
}

export interface SourceFile {
	readonly name: string;
	code: string;
}

/**
 * Plan a consistent rename for internal identifier names that spell a tell.
 *
 * Only compound names are considered (never the bare API word), and a name is
 * rejected when it occurs anywhere inside a string literal of any file: such a
 * name is reached through text (storage keys, embedded scripts, protocols,
 * chrome.* shims) and must keep its exact runtime value. Everything left is a
 * pure code identifier whose every use is a syntax-level reference, so a
 * consistent rename across all files cannot change behaviour.
 */
export function planIdentifierRenames(
	files: readonly SourceFile[],
	tells: RegExp,
	reserved: readonly string[],
	exact: readonly string[] = []
): string[] {
	const bare = new Set(["proxy", "Proxy", "transport", "Transport", "relay", "cloak", "games", "incognito", ...reserved]);
	const candidates = new Set<string>();
	const strings: string[] = [];
	const collect = (node: ts.Node) => {
		if (ts.isIdentifier(node)) {
			const compound = node.text.length > 5 && tells.test(node.text) && !bare.has(node.text) && !reserved.includes(node.text);
			if (compound || exact.includes(node.text)) candidates.add(node.text);
		} else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node))
			strings.push(node.text);
		ts.forEachChild(node, collect);
	};
	for (const file of files) {
		const source = ts.createSourceFile(file.name, file.code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
		if (source.parseDiagnostics.length === 0) collect(source);
	}
	const corpus = strings.join("\n");
	return [...candidates].filter((name) => exact.includes(name) || !corpus.includes(name)).sort();
}

/** Apply a rename map to every identifier reference. Files are parsed again and rejected on failure. */
export function applyIdentifierRenames(files: readonly SourceFile[], renames: ReadonlyMap<string, string>): SourceFile[] {
	if (renames.size === 0) return [...files];
	return files.map(({ name, code }) => {
		const source = ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
		if (source.parseDiagnostics.length > 0) return { name, code };
		const edits: Edit[] = [];
		const visit = (node: ts.Node) => {
			if (ts.isIdentifier(node)) {
				const to = renames.get(node.text);
				if (to) edits.push({ start: node.getStart(source), end: node.getEnd(), text: to });
			}
			ts.forEachChild(node, visit);
		};
		visit(source);
		if (edits.length === 0) return { name, code };
		edits.sort((a, b) => b.start - a.start);
		let out = code;
		for (const edit of edits) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
		const check = ts.createSourceFile(name, out, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
		if (check.parseDiagnostics.length > 0) throw new Error(`[strings] ${name} no longer parses after renaming identifiers`);
		return { name, code: out };
	});
}
