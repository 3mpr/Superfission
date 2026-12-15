import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');

test('Cloudflare Pages config points at the static dist output', async () => {
	const wrangler = await read('wrangler.toml');
	assert.match(wrangler, /^name\s*=\s*"superfission"$/m);
	assert.match(wrangler, /^pages_build_output_dir\s*=\s*"\.\/dist"$/m);
	assert.match(wrangler, /^compatibility_date\s*=\s*"\d{4}-\d{2}-\d{2}"$/m);
});

test('Cloudflare Pages Functions expose the built-in Wisp relay', async () => {
	const handler = await read('functions/_lib/wisp.js');
	assert.match(handler, /import \{ handle \} from '@cryosleep\/wisp\/workers';/);
	assert.match(handler, /url\.pathname !== '\/wisp'/);
	assert.match(handler, /return handle\(request\);/);
	assert.match(handler, /originHost !== url\.host/);
	const index = await read('functions/wisp/index.js');
	const catchall = await read('functions/wisp/[[path]].js');
	for (const source of [index, catchall]) {
		assert.match(source, /handleWispRequest\(context\.request\)/);
	}
	const pkg = JSON.parse(await read('package.json'));
	assert.equal(pkg.dependencies['@cryosleep/wisp'], '0.1.2');
});

test('static assets stay off the Functions invocation path', async () => {
	const routes = JSON.parse(await read('public/_routes.json'));
	assert.equal(routes.version, 1);
	assert.ok(routes.include.includes('/wisp/'));
	assert.ok(routes.include.includes('/wisp/*'));
	assert.ok(!routes.include.includes('/*'));
	assert.deepEqual(routes.exclude, []);
});

test('static Cloudflare build and deployment scripts are wired up', async () => {
	const pkg = JSON.parse(await read('package.json'));
	assert.equal(pkg.scripts['build:cloudflare'], 'node build/cloudflare.mjs');
	assert.match(pkg.scripts['deploy:cloudflare'], /wrangler@4 pages deploy dist/);
	const builder = await read('build/cloudflare.mjs');
	assert.match(builder, /copyFileSync/);
	assert.match(builder, /rmSync/);
	assert.match(builder, /STATIC_BUILD: '1'/);
	const workflow = await read('.github/workflows/cloudflare-pages.yml');
	assert.match(workflow, /pnpm build:cloudflare/);
	assert.match(workflow, /cloudflare\/wrangler-action@v3/);
	assert.match(workflow, /secrets\.CLOUDFLARE_API_TOKEN/);
	assert.match(workflow, /pages deploy dist/);
});

test('README documents the Cloudflare Pages deployment', async () => {
	const readme = await read('README.md');
	assert.match(readme, /### Cloudflare Pages/);
	assert.match(readme, /pnpm build:cloudflare/);
	assert.match(readme, /functions\/wisp\//);
});
