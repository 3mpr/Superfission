import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Cloudflare Pages checks out a clean tree without the gitignored config.toml
// and may keep a previously committed static dist/ checkout. Match the CI
// static build: seed the example config when missing, remove old output, and
// run Astro's static build with STATIC_BUILD=1.
const root = fileURLToPath(new URL('../', import.meta.url));
const configPath = resolve(root, 'config.toml');
if (!existsSync(configPath)) {
	copyFileSync(resolve(root, 'config.example.toml'), configPath);
	console.warn('[cloudflare] config.toml missing; copied config.example.toml');
}

rmSync(resolve(root, 'dist'), { recursive: true, force: true });

const result = spawnSync(
	process.execPath,
	[
		resolve(root, 'node_modules/astro/bin/astro.mjs'),
		'build'
	],
	{
		cwd: root,
		stdio: 'inherit',
		env: { ...process.env, STATIC_BUILD: '1' }
	}
);
if (result.error) throw result.error;
process.exit(result.status ?? 1);
