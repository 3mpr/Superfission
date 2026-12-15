import assert from 'node:assert/strict';
import test from 'node:test';

const {
	chooseWispServer,
	defaultWispCandidates,
	resolveDefaultWisp,
	resolveWispCandidates,
	sameOriginWispUrl
} = await import('./wispDefault.ts').catch(() => ({}));

test('first visits use the configured default on static and server deployments', () => {
	assert.equal(typeof chooseWispServer, 'function');
	assert.equal(chooseWispServer(null), 'default');
});

test('saved WISP choices retain their behavior', () => {
	assert.equal(typeof chooseWispServer, 'function');
	assert.equal(chooseWispServer('custom'), 'custom');
	assert.equal(chooseWispServer('default'), 'default');
	assert.equal(chooseWispServer('generated'), 'generated');
});

test('same-origin Wisp URLs derive ws/wss endpoints at the origin root', () => {
	assert.equal(sameOriginWispUrl('https://superfission.pages.dev/en_US/browser/'), 'wss://superfission.pages.dev/wisp/');
	assert.equal(sameOriginWispUrl('http://localhost:8080/en_US/?x=1#y'), 'ws://localhost:8080/wisp/');
	assert.equal(sameOriginWispUrl('file:///tmp/index.html'), null);
	assert.equal(sameOriginWispUrl(''), null);
});

test('default candidates prefer the built-in relay and keep the remote fallback', () => {
	assert.deepEqual(
		defaultWispCandidates('wss://wisp.freewisp.org/', 'https://superfission.pages.dev/'),
		['wss://superfission.pages.dev/wisp/', 'wss://wisp.freewisp.org/']
	);
	assert.deepEqual(defaultWispCandidates('wss://wisp.freewisp.org/', ''), ['wss://wisp.freewisp.org/']);
});

test('a reachable built-in relay is selected before any public fallback', async () => {
	const probed = [];
	const url = await resolveWispCandidates(
		['wss://page.example/wisp/', 'wss://wisp.freewisp.org/'],
		async value => {
			probed.push(value);
			return true;
		},
		async () => {
			throw new Error('should not generate');
		},
		() => assert.fail('should not save a fallback choice')
	);
	assert.equal(url, 'wss://page.example/wisp/');
	assert.deepEqual(probed, ['wss://page.example/wisp/']);
});

test('an unreachable built-in relay falls through to the remote default', async () => {
	const probed = [];
	const saved = [];
	const url = await resolveWispCandidates(
		['wss://page.example/wisp/', 'wss://wisp.freewisp.org/'],
		async value => {
			probed.push(value);
			return value === 'wss://wisp.freewisp.org/';
		},
		async () => {
			throw new Error('should not generate');
		},
		choice => saved.push(choice)
	);
	assert.equal(url, 'wss://wisp.freewisp.org/');
	assert.deepEqual(probed, ['wss://page.example/wisp/', 'wss://wisp.freewisp.org/']);
	assert.deepEqual(saved, []);
});

test('a reachable core WISP is used without changing the saved selection', async () => {
	const saved = [];
	const probed = [];
	const url = await resolveDefaultWisp(
		'ws://localhost:8080/wisp/',
		async value => {
			probed.push(value);
			return true;
		},
		async () => {
			throw new Error('should not generate');
		},
		choice => saved.push(choice)
	);
	assert.equal(url, 'ws://localhost:8080/wisp/');
	assert.deepEqual(probed, ['ws://localhost:8080/wisp/']);
	assert.deepEqual(saved, []);
});

test('a failed core WISP selects and persists a validated generated server', async () => {
	const saved = [];
	const url = await resolveDefaultWisp(
		'ws://localhost:8080/wisp/',
		async () => false,
		async () => 'wss://generated.example/wisp/',
		choice => saved.push(choice)
	);
	assert.equal(url, 'wss://generated.example/wisp/');
	assert.deepEqual(saved, ['generated']);
});

test('a failed generation leaves the saved choice unchanged', async () => {
	const saved = [];
	await assert.rejects(
		resolveDefaultWisp(
			'ws://localhost:8080/wisp/',
			async () => false,
			async () => {
				throw new Error('no live generated wisp server found');
			},
			choice => saved.push(choice)
		),
		/no live generated wisp server found/
	);
	assert.deepEqual(saved, []);
});
