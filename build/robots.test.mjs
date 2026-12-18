import assert from "node:assert/strict";
import { test } from "node:test";
import { staticRobotsTxt } from "./robots.ts";
import { PAYLOAD_FILE } from "./pack.ts";
import { NEBULA_SCRUB_WORDS } from "./scrub.ts";
import { TELL_PATTERN } from "./stealth.ts";

// node --import tsx --test build/robots.test.mjs

test("the static robots.txt lets categorisation crawlers read the static pages", () => {
	const text = staticRobotsTxt();
	assert.match(text, /^User-Agent: \*\nAllow: \/\n/, "every crawler may fetch every page");
	assert.equal(text.match(/^Disallow: .*$/gm)?.length, 1, "exactly one rule is restricted");
	assert.ok(text.endsWith(`Disallow: /*${PAYLOAD_FILE}\n`), "the restriction is the application payload");
	assert.doesNotMatch(text, /\/uv\b|sitemap/i, "no legacy paths and no sitemap that the build does not produce");
	for (const word of NEBULA_SCRUB_WORDS) assert.ok(!text.toLowerCase().includes(word), `no "${word}"`);
	assert.doesNotMatch(text, new RegExp(TELL_PATTERN.source, "i"));
});
