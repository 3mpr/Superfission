import { createHash } from 'node:crypto';

// The three classic scripts in scramjet-controller 0.1.0 each bundle the
// same RPC helper (805). Keep both ends of every channel on the same wire
// format and fail closed if a dependency upgrade changes the bundles.
const bundles = new Set([
	'7b517399cd6df20ef6d8089adb4c72cb08e53894e34d6a39aead093563478ea4', // api
	'8cc89fce200c20c79f5e3fb9608555fcc9e0c2f53eccad79cc97855b4296ab1f', // inject
	'805309725993d31a8e540c20c575dcc176a86e7fdfc6b9d69ccf4ee8f94c736d'  // sw
]);

// Prefer a native transfer, including for injected uploads where upstream
// omits the transfer list. Older WebKit cannot transfer streams at all.
// Relay one chunk per pull there: buffering the whole response breaks SSE,
// long-running chat requests and media. The HTTP request is never replayed.
const streamBridge = `
	// Capture this before client hooks wrap page messages in an envelope.
	const post = MessagePort.prototype.postMessage;
	let transferableStreams;
	function sendBody(send, id, packet, transfers) {
		const message = packet[id];
		const data = message.$args ?? message.$data;
		if (!data || !Object.hasOwn(data, 'body')) return send(packet, transfers);
		const body = data.body;
		if (!(body instanceof ReadableStream)) {
			// The remote transport supplies [null] for a bodyless response.
			return send(packet, body instanceof ArrayBuffer ? transfers : []);
		}
		if (transferableStreams !== false) {
			try {
				send(packet, [body]);
				transferableStreams = true;
				return;
			} catch (error) {
				if (body.locked || (error.name !== 'DataCloneError' && error.name !== 'TypeError')) throw error;
				transferableStreams = false;
			}
		}
		const { port1, port2 } = new MessageChannel();
		const reader = body.getReader();
		let closed = false;
		function close() {
			closed = true;
			port1.close();
			reader.releaseLock();
		}
		port1.onmessage = async ({ data }) => {
			if (data === 'cancel') {
				reader.cancel().catch(() => {});
				close();
				return;
			}
			try {
				const result = await reader.read();
				if (closed) return;
				post.call(port1, result);
				if (result.done) close();
			} catch (error) {
				if (closed) return;
				post.call(port1, { error: String(error) });
				close();
			}
		};
		const key = message.$args ? '$args' : '$data';
		try {
			send({ [id]: { ...message, [key]: { ...data, body: port2 } } }, [port2]);
		} catch (error) {
			close();
			port2.close();
			throw error;
		}
	}
	function receiveBody(message) {
		const data = message.$args ?? message.$data;
		const port = data?.body;
		if (!(port instanceof MessagePort)) return;
		data.body = new ReadableStream({
			start(controller) {
				port.onmessage = ({ data }) => {
					if (data.error) controller.error(new Error(data.error));
					else if (data.done) controller.close();
					else return controller.enqueue(data.value);
					port.close();
				};
			},
			pull() { post.call(port, 'pull'); },
			cancel() { post.call(port, 'cancel'); port.close(); }
		}, { highWaterMark: 0 });
	}
`;

export function patchControllerStreams(source: string): string {
	if (!bundles.has(createHash('sha256').update(source).digest('hex'))) {
		throw new Error('Unexpected controller bundle: review the MessagePort stream bridge before upgrading');
	}
	return source
		// Firefox can stall fetching a nested virtual WASM URL while the
		// worker is starting. Reuse the exact bootstrap cached for its page.
		.replace('s+=r(this.prefix+this.controller.config.virtualWasmPath)', `
			s+=this.controller.wasmPayload && /Firefox\\//.test(navigator.userAgent)
				? (t ? r("data:text/javascript;base64," + btoa(this.controller.wasmPayload)) : this.controller.wasmPayload)
				: r(this.prefix+this.controller.config.virtualWasmPath)`)
		.replace(/805\(e,t,[ro]\)\{/, match => match + streamBridge)
		.replace(/this\.sendRaw=([ro])\}recieve/, 'this.sendRaw=(packet,list)=>sendBody($1,t,packet,list)}recieve')
		.replace('if(null==t||"object"!=typeof t)return;', '$&receiveBody(t);');
}
