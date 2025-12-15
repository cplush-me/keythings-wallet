import { describe, it, expect, vi, beforeEach } from 'vitest';

type GlobalDiagnostics = {
	peek: () => readonly { message: string }[];
	drain: () => readonly { message: string }[];
};

const isRecord = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null;

type DiagnosticsGlobal = typeof globalThis & {
	__KEETA_DIAGNOSTICS_DEV__?: boolean;
	__KEETA_DIAGNOSTICS__?: GlobalDiagnostics;
};

const isGlobalDiagnostics = (value: unknown): value is GlobalDiagnostics => {
	if (!isRecord(value)) {
		return(false);
	}
	const peek = value['peek'];
	const drain = value['drain'];
	return(typeof peek === 'function' && typeof drain === 'function');
};

const importFreshDiagnostics = async () => {
	vi.resetModules();
	const globalObject: DiagnosticsGlobal = globalThis;
	Reflect.deleteProperty(globalObject, '__KEETA_DIAGNOSTICS_DEV__');
	Reflect.deleteProperty(globalObject, '__KEETA_DIAGNOSTICS__');
	return(await import('~/lib/diagnostics'));
};

describe('diagnostics', () => {
	beforeEach(() => {
		vi.resetModules();
		Reflect.deleteProperty(globalThis, '__KEETA_DIAGNOSTICS_DEV__');
		Reflect.deleteProperty(globalThis, '__KEETA_DIAGNOSTICS__');
	});

	it('records events with sensitive fields scrubbed', async () => {
		const diagnostics = await importFreshDiagnostics();

		diagnostics.recordDiagnosticEvent(
			'error',
			'leaked 0xabcdef1234567890 token ABCDEFGHIJKLMNOPQRST and number 1234567890123',
			'at 0xdeadbeefcafebabe'
		);

		const snapshot = diagnostics.getDiagnosticEventsSnapshot();
		expect(snapshot).toHaveLength(1);
		expect(snapshot[0].message).not.toContain('0xabcdef');
		expect(snapshot[0].message).toContain('[REDACTED]');
		expect(snapshot[0].stack).toContain('[REDACTED]');
	});

	it('caps buffer at 20 events and drops oldest', async () => {
		const diagnostics = await importFreshDiagnostics();

		for (let i = 0; i < 25; i += 1) {
			diagnostics.recordDiagnosticEvent('error', `event ${i}`);
		}

		const snapshot = diagnostics.getDiagnosticEventsSnapshot();
		expect(snapshot).toHaveLength(20);
		expect(snapshot[0].message).toBe('event 5');
		expect(snapshot[19].message).toBe('event 24');
	});

	it('drains events and clears buffer', async () => {
		const diagnostics = await importFreshDiagnostics();

		diagnostics.recordDiagnosticEvent('error', 'one');
		diagnostics.recordDiagnosticEvent('error', 'two');

		const drained = diagnostics.drainDiagnosticEvents();
		expect(drained).toHaveLength(2);
		expect(diagnostics.getDiagnosticEventsSnapshot()).toHaveLength(0);
	});

	it('exposes global peek/drain helpers in dev override mode', async () => {
		vi.resetModules();
		const globalObject: DiagnosticsGlobal = globalThis;
		globalObject.__KEETA_DIAGNOSTICS_DEV__ = true;
		Reflect.deleteProperty(globalObject, '__KEETA_DIAGNOSTICS__');

		const diagnostics = await import('~/lib/diagnostics');

		diagnostics.recordDiagnosticEvent('error', 'hello');

		const maybeGlobal = globalObject.__KEETA_DIAGNOSTICS__;
		expect(maybeGlobal).toBeDefined();
		if (!maybeGlobal) {
			throw(new Error('Expected __KEETA_DIAGNOSTICS__ to be defined'));
		}
		if (!isGlobalDiagnostics(maybeGlobal)) {
			throw(new Error('Expected __KEETA_DIAGNOSTICS__ to expose peek/drain functions'));
		}

		const peekResult = maybeGlobal.peek();
		expect(peekResult).toHaveLength(1);
		expect(peekResult[0].message).toBe('hello');

		const drainResult = maybeGlobal.drain();
		expect(drainResult).toHaveLength(1);
		expect(diagnostics.getDiagnosticEventsSnapshot()).toHaveLength(0);
	});
});
