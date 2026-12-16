import assert from 'node:assert/strict';
import test from 'node:test';
import {
	createAIChatClient,
	requestAIChatStream,
	requestAIChatTurnStream
} from './aiChat.ts';

const connection = {
	baseUrl: 'https://provider.example/v1',
	apiKey: 'test-only-key',
	model: 'test-model'
};
const messages = [{ role: 'user', content: 'Hello' }];
const sampleTools = [
	{
		type: 'function',
		function: {
			name: 'lookup',
			description: 'Look up the weather',
			parameters: {
				type: 'object',
				properties: { q: { type: 'string' } },
				required: ['q']
			}
		}
	}
];

const encoder = new TextEncoder();

function ssePayload(value) {
	return `data: ${typeof value === 'string' ? value : JSON.stringify(value)}\n\n`;
}

function contentChunk(text, finishReason = null) {
	return { choices: [{ delta: { content: text }, finish_reason: finishReason }] };
}

/**
 * Fake Response shaped like the parts aiChat actually uses:
 * `status`, `redirected`, `headers.get`, and `body.getReader()`
 * yielding encoded chunks, plus `body.cancel()`.
 */
function fakeResponse(chunks, { status = 200, contentType = 'text/event-stream; charset=utf-8', headers = {} } = {}) {
	let index = 0;
	let cancels = 0;
	const reader = {
		read() {
			if (index >= chunks.length) {
				return Promise.resolve({ done: true, value: undefined });
			}
			const chunk = chunks[index++];
			const value = typeof chunk === 'string' ? encoder.encode(chunk) : chunk;
			return Promise.resolve({ done: false, value });
		},
		cancel() {
			cancels++;
			return Promise.resolve();
		},
		releaseLock() {}
	};
	const response = {
		status,
		redirected: false,
		headers: {
			get(name) {
				const key = String(name).toLowerCase();
				if (key === 'content-type') return contentType;
				return headers[key] ?? null;
			}
		},
		body: {
			getReader: () => reader,
			cancel() {
				cancels++;
				return Promise.resolve();
			}
		}
	};
	return { response, cancels: () => cancels };
}

function byteSlices(text, size = 5) {
	const bytes = encoder.encode(text);
	const slices = [];
	for (let offset = 0; offset < bytes.length; offset += size) {
		slices.push(bytes.subarray(offset, offset + size));
	}
	return slices;
}

function fakeWindow(client) {
	return Object.assign(new EventTarget(), {
		client,
		controller: {},
		setTimeout,
		clearTimeout
	});
}

function fixture(fetchImpl) {
	const calls = [];
	const client = {
		fetch(url, init) {
			assert.equal(this, client, 'preserve the BareCompatibleClient receiver');
			calls.push({ url, init });
			return fetchImpl(url, init);
		}
	};
	const win = fakeWindow(client);
	const api = createAIChatClient({
		getWindow: () => win,
		waitForController: () => Promise.resolve(),
		readyTimeoutMs: 200,
		requestTimeoutMs: 1000
	});
	return { api, win, calls };
}

test('SSE stream emits content deltas in order and returns the full text', async () => {
	const streamText =
		ssePayload(contentChunk('Hel')) +
		': keepalive\n\n' +
		ssePayload(contentChunk('lo café')) +
		ssePayload(contentChunk('', 'stop')) +
		ssePayload('[DONE]');
	// 5-byte slices split mid-line, mid-JSON, and mid-UTF-8-character.
	const { response } = fakeResponse(byteSlices(streamText));
	const { api, calls } = fixture(async () => response);
	const deltas = [];
	const result = await api.requestAIChatStream(connection, messages, delta => {
		deltas.push(delta);
	});
	assert.equal(result, 'Hello café');
	assert.deepEqual(deltas, [{ text: 'Hel' }, { text: 'lo café' }]);
	assert.equal(calls.length, 1);
	assert.equal(calls[0].url, 'https://provider.example/v1/chat/completions');
	assert.equal(calls[0].init.method, 'POST');
	assert.equal(calls[0].init.redirect, 'error');
	assert.equal('signal' in calls[0].init, false);
	assert.deepEqual(calls[0].init.headers, [
		['Authorization', 'Bearer test-only-key'],
		['Accept', 'application/json'],
		['Content-Type', 'application/json']
	]);
	assert.deepEqual(JSON.parse(calls[0].init.body), {
		model: 'test-model',
		messages,
		stream: true
	});
});

test('SSE tool-call stream assembles calls and only emits content deltas', async () => {
	const streamText =
		ssePayload({ choices: [{ delta: { content: 'Checking…' } }] }) +
		ssePayload({
			choices: [
				{
					delta: {
						tool_calls: [
							{
								index: 0,
								id: 'call_1',
								function: { name: 'lookup', arguments: '{"q":"wea' }
							}
						]
					}
				}
			]
		}) +
		ssePayload({
			choices: [
				{
					delta: { tool_calls: [{ index: 0, function: { arguments: 'ther"}' } }] },
					finish_reason: 'tool_calls'
				}
			]
		}) +
		ssePayload('[DONE]');
	const { response } = fakeResponse([streamText.slice(0, 40), streamText.slice(40)]);
	const { api, calls } = fixture(async () => response);
	const deltas = [];
	const turn = await api.requestAIChatTurnStream(
		connection,
		messages,
		sampleTools,
		delta => deltas.push(delta)
	);
	assert.deepEqual(turn, {
		content: 'Checking…',
		toolCalls: [{ id: 'call_1', name: 'lookup', args: { q: 'weather' } }]
	});
	assert.deepEqual(deltas, [{ text: 'Checking…' }]);
	const body = JSON.parse(calls[0].init.body);
	assert.equal(body.stream, true);
	assert.deepEqual(body.tools, sampleTools);
	assert.equal(body.tool_choice, 'auto');
});

test('SSE tool-call-only stream returns null content and no deltas', async () => {
	const streamText =
		ssePayload({
			choices: [
				{
					delta: {
						tool_calls: [
							{
								index: 0,
								id: 'call_9',
								function: { name: 'lookup', arguments: '{"q":"news"}' }
							}
						]
					},
					finish_reason: 'tool_calls'
				}
			]
		}) +
		ssePayload('[DONE]');
	const { response } = fakeResponse([streamText]);
	const { api } = fixture(async () => response);
	const deltas = [];
	const turn = await api.requestAIChatTurnStream(
		connection,
		messages,
		sampleTools,
		delta => deltas.push(delta)
	);
	assert.deepEqual(turn, {
		content: null,
		toolCalls: [{ id: 'call_9', name: 'lookup', args: { q: 'news' } }]
	});
	assert.deepEqual(deltas, []);
});

test('non-SSE JSON fallback emits exactly one delta and returns the parsed text', async () => {
	const body = JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Plain answer' } }] });
	const { response } = fakeResponse(byteSlices(body, 7), {
		contentType: 'application/json'
	});
	const { api, calls } = fixture(async () => response);
	const deltas = [];
	const result = await api.requestAIChatStream(connection, messages, delta => {
		deltas.push(delta);
	});
	assert.equal(result, 'Plain answer');
	assert.deepEqual(deltas, [{ text: 'Plain answer' }]);
	assert.equal(JSON.parse(calls[0].init.body).stream, true);
});

test('non-SSE JSON tool-call fallback parses the turn and emits no delta', async () => {
	const body = JSON.stringify({
		choices: [
			{
				message: {
					role: 'assistant',
					content: null,
					tool_calls: [
						{
							id: 'call_1',
							type: 'function',
							function: { name: 'lookup', arguments: '{"q":"weather"}' }
						}
					]
				}
			}
		]
	});
	const { response } = fakeResponse([body], { contentType: 'application/json' });
	const { api } = fixture(async () => response);
	const deltas = [];
	const turn = await api.requestAIChatTurnStream(
		connection,
		messages,
		sampleTools,
		delta => deltas.push(delta)
	);
	assert.deepEqual(turn, {
		content: null,
		toolCalls: [{ id: 'call_1', name: 'lookup', args: { q: 'weather' } }]
	});
	assert.deepEqual(deltas, []);
});

test('an SSE stream with no usable content or tool calls is rejected like parseChatTurn', async () => {
	for (const streamText of [
		ssePayload('[DONE]'),
		ssePayload('{malformed json') + ssePayload(contentChunk('   ', 'stop')),
		''
	]) {
		const { response } = fakeResponse(streamText ? [streamText] : []);
		const { api, calls } = fixture(async () => response);
		await assert.rejects(
			api.requestAIChatStream(connection, messages, () => {}),
			error => {
				assert.equal(error.name, 'AIChatError');
				assert.match(error.message, /no usable assistant text/);
				return true;
			}
		);
		assert.equal(calls.length, 1);
	}
});

test('HTTP errors reject before any delta is emitted', async () => {
	const { response } = fakeResponse([ssePayload(contentChunk('secret'))], { status: 401 });
	const { api, calls } = fixture(async () => response);
	const deltas = [];
	await assert.rejects(
		api.requestAIChatStream(connection, messages, delta => deltas.push(delta)),
		error => {
			assert.equal(error.name, 'AIChatError');
			assert.match(error.message, /HTTP 401.*API key/);
			assert.doesNotMatch(error.message, /secret/);
			return true;
		}
	);
	assert.equal(calls.length, 1);
	assert.deepEqual(deltas, []);
});

test('a redirect status is refused without emitting deltas', async () => {
	const { response } = fakeResponse([ssePayload(contentChunk('secret'))], { status: 302 });
	const { api } = fixture(async () => response);
	const deltas = [];
	await assert.rejects(
		api.requestAIChatStream(connection, messages, delta => deltas.push(delta)),
		error => {
			assert.equal(error.name, 'AIChatError');
			assert.match(error.message, /returned a redirect/);
			return true;
		}
	);
	assert.deepEqual(deltas, []);
});

test('an oversized SSE stream is rejected incrementally past the 2 MB bound', async () => {
	const megabyte = encoder.encode('x'.repeat(1024 * 1024));
	const { response, cancels } = fakeResponse([megabyte, megabyte, megabyte]);
	const { api } = fixture(async () => response);
	const deltas = [];
	await assert.rejects(
		api.requestAIChatStream(connection, messages, delta => deltas.push(delta)),
		error => {
			assert.equal(error.name, 'AIChatError');
			assert.match(error.message, /exceeded the 2 MB limit/);
			return true;
		}
	);
	assert.ok(cancels() >= 1, 'the oversized stream is canceled');
	assert.deepEqual(deltas, []);
});

test('an oversized SSE Content-Length is rejected before reading', async () => {
	const { response, cancels } = fakeResponse([ssePayload(contentChunk('x'))], {
		headers: { 'content-length': '2097153' }
	});
	const { api } = fixture(async () => response);
	await assert.rejects(
		api.requestAIChatStream(connection, messages, () => {}),
		error => {
			assert.equal(error.name, 'AIChatError');
			assert.match(error.message, /exceeded the 2 MB limit/);
			return true;
		}
	);
	assert.ok(cancels() >= 1);
});

test('pre-aborted signals reject before any fetch or delta', async () => {
	const { response } = fakeResponse([ssePayload(contentChunk('x'))]);
	const { api, calls } = fixture(async () => response);
	const abort = new AbortController();
	abort.abort();
	const deltas = [];
	await assert.rejects(
		api.requestAIChatStream(connection, messages, delta => deltas.push(delta), abort.signal),
		error => error.name === 'AbortError'
	);
	assert.equal(calls.length, 0);
	assert.deepEqual(deltas, []);
});

test('invalid model or messages reject before any fetch', async () => {
	const { response } = fakeResponse([ssePayload(contentChunk('x'))]);
	const { api, calls } = fixture(async () => response);
	await assert.rejects(
		api.requestAIChatStream({ ...connection, model: '' }, messages, () => {}),
		error => error.name === 'AIChatError' && /model name/.test(error.message)
	);
	await assert.rejects(
		api.requestAIChatStream(connection, [], () => {}),
		error => error.name === 'AIChatError' && /user or assistant messages/.test(error.message)
	);
	assert.equal(calls.length, 0);
});

test('module-level stream wrappers route through the default Relay client', async () => {
	const oldWindow = globalThis.window;
	const sseText =
		ssePayload(contentChunk('Wrapped ')) +
		ssePayload({
			choices: [
				{
					delta: {
						tool_calls: [
							{
								index: 0,
								id: 'call_1',
								function: { name: 'lookup', arguments: '{"q":"x"}' }
							}
						]
					},
					finish_reason: 'tool_calls'
				}
			]
		});
	let plain = false;
	const calls = [];
	const client = {
		fetch(url, init) {
			calls.push({ url, init });
			if (!plain) {
				plain = true;
				return Promise.resolve(fakeResponse([sseText]).response);
			}
			return Promise.resolve(
				fakeResponse([ssePayload(contentChunk('second'))]).response
			);
		}
	};
	globalThis.window = fakeWindow(client);
	try {
		const deltas = [];
		const turn = await requestAIChatTurnStream(
			connection,
			messages,
			sampleTools,
			delta => deltas.push(delta)
		);
		assert.deepEqual(turn, {
			content: 'Wrapped ',
			toolCalls: [{ id: 'call_1', name: 'lookup', args: { q: 'x' } }]
		});
		assert.deepEqual(deltas, [{ text: 'Wrapped ' }]);

		const secondDeltas = [];
		assert.equal(
			await requestAIChatStream(connection, messages, delta => secondDeltas.push(delta)),
			'second'
		);
		assert.deepEqual(secondDeltas, [{ text: 'second' }]);
		assert.equal(calls.length, 2);
		assert.equal(JSON.parse(calls[0].init.body).stream, true);
	} finally {
		if (oldWindow === undefined) delete globalThis.window;
		else globalThis.window = oldWindow;
	}
});
