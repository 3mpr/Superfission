import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { controllerPath } from '@mercuryworkshop/scramjet-controller/path';
import { patchControllerStreams } from './controllerStreams.ts';

// Instantiate the actual bundled RPC module in isolation. The worker and
// injected page use different builds; neither needs a browser to send bytes.
function rpcClass(name) {
	const file = join(controllerPath, `controller.${name}.js`);
	const source = patchControllerStreams(readFileSync(file, 'utf8'));
	new vm.Script(source);
	const start = source.indexOf('var e={') + 'var e='.length;
	const end = source.indexOf('},t={};function ', start) + 1;
	const factory = vm.runInNewContext(`(${source.slice(start, end)})[805]`, {
		MessageChannel, MessagePort, ReadableStream, ArrayBuffer
	});
	const exports = {};
	factory({}, exports, { d: (target, getters) => Object.defineProperty(target, 'C', { get: getters.C }) });
	return exports.C;
}

function channel(t, name, request, native = false) {
	const Api = rpcClass('api');
	const Client = rpcClass(name);
	const { port1, port2 } = new MessageChannel();
	t.after(() => { port1.close(); port2.close(); });
	const send = port => (data, transfers) => {
		if (!native && transfers?.some(value => value instanceof ReadableStream)) {
			throw new DOMException('Stream transfers unavailable', 'DataCloneError');
		}
		port.postMessage(data, transfers);
	};
	const api = new Api({ request }, 'fixture', send(port1));
	const client = new Client({}, 'fixture', send(port2));
	port1.onmessage = event => api.recieve(event.data);
	port2.onmessage = event => client.recieve(event.data);
	return body => client.call('request', { body }, name === 'sw' && body ? [body] : []);
}

for (const name of ['inject', 'sw']) for (const native of [true, false]) {
	test(`${name} RPC streams binary uploads and responses once with native transfers ${native ? 'on' : 'off'}`, async t => {
		let requests = 0;
		const request = channel(t, name, async ({ body }) => {
			requests++;
			if (body === null) return [{ body: null, status: 204 }, [null]];
			const response = new Response(await new Response(body).arrayBuffer());
			return [{ body: response.body }, [response.body]];
		}, native);
		const bytes = new Uint8Array([1, 0, 255, 13]);
		const result = await request(new Response(bytes).body);
		assert.deepEqual(new Uint8Array(await new Response(result.body).arrayBuffer()), bytes);
		assert.deepEqual(await request(null), { body: null, status: 204 });
		assert.equal(requests, 2);
	});
}

test('fallback delivers the first chunk before completion and forwards reader cancellation', { timeout: 3000 }, async t => {
	const cancelled = Promise.withResolvers();
	const body = new ReadableStream({
		start(controller) { controller.enqueue(new Uint8Array([1])); },
		cancel() { cancelled.resolve(); }
	});
	const request = channel(t, 'sw', async () => [{ body }, [body]]);
	const reader = (await request(null)).body.getReader();
	assert.deepEqual((await reader.read()).value, new Uint8Array([1]));
	await reader.cancel();
	await cancelled.promise;
	assert.equal(body.locked, false);
});

test('a source error reaches the receiving stream', { timeout: 3000 }, async t => {
	const body = new ReadableStream({ pull(controller) { controller.error(new Error('fixture interrupted')); } });
	const request = channel(t, 'inject', async () => [{ body }, [body]]);
	await assert.rejects((await request(null)).body.getReader().read(), /fixture interrupted/);
});
