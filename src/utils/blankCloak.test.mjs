import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./blankCloak.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
	compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
}).outputText;
const module = { exports: {} };
new Function("module", "exports", compiled)(module, module.exports);
const { browserWorkspaceCloakUrl, escapeHtmlAttribute } = module.exports;

test("about:blank cloak targets the localized Browser Workspace instead of the launch page", () => {
	assert.equal(
		browserWorkspaceCloakUrl("https://nebula.example/en_US/settings/tab/?mode=cloak#tab"),
		"https://nebula.example/en_US/browser/"
	);
	assert.equal(
		browserWorkspaceCloakUrl("https://nebula.example/jp/settings/tab/index.html"),
		"https://nebula.example/jp/browser/"
	);
});

test("about:blank cloak keeps a static package prefix", () => {
	assert.equal(
		browserWorkspaceCloakUrl("https://cdn.jsdelivr.net/gh/3mpr/Superfission@abc/dist/en_US/settings/tab/index.svg"),
		"https://cdn.jsdelivr.net/gh/3mpr/Superfission@abc/dist/en_US/browser/"
	);
});

test("blob cloak HTML safely quotes its app URL", () => {
	assert.equal(
		escapeHtmlAttribute(`https://nebula.example/a?x=1&y="<ok>`),
		"https://nebula.example/a?x=1&amp;y=&quot;&lt;ok&gt;"
	);
});
