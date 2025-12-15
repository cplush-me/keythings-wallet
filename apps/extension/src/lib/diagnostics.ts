export type DiagnosticEventType = 'error' | 'unhandledrejection';

export type DiagnosticEvent = {
	readonly type: DiagnosticEventType;
	readonly message: string;
	readonly timestamp: number;
	readonly stack?: string;
};

const MAX_EVENTS = 20;
const diagnosticsBuffer: DiagnosticEvent[] = [];

const ADDRESS_PATTERN = /0x[a-f0-9]{6,}/gi;
const LARGE_NUMBER_PATTERN = /\b\d{10,}\b/g;
const TOKEN_PATTERN = /(?:(?:[A-Z0-9]{20,})|(?:[-a-z0-9]{30,}))/g;

function scrubSensitiveText(input: string | undefined | null): string {
	if (!input) {
		return('');
	}
	let sanitized = input.replace(ADDRESS_PATTERN, '[REDACTED]');
	sanitized = sanitized.replace(LARGE_NUMBER_PATTERN, '[REDACTED]');
	sanitized = sanitized.replace(TOKEN_PATTERN, '[REDACTED]');
	if (sanitized.length > 4000) {
		sanitized = `${sanitized.slice(0, 3997)}...`;
	}
	return(sanitized);
}

export function recordDiagnosticEvent(
	type: DiagnosticEventType,
	message: string,
	stack?: string
): void {
	const event: DiagnosticEvent = {
		type,
		message: scrubSensitiveText(message),
		stack: stack ? scrubSensitiveText(stack) : undefined,
		timestamp: Date.now()
	};

	diagnosticsBuffer.push(event);
	if (diagnosticsBuffer.length > MAX_EVENTS) {
		diagnosticsBuffer.shift();
	}
}

export function getDiagnosticEventsSnapshot(): readonly DiagnosticEvent[] {
	return(diagnosticsBuffer.slice());
}

export function drainDiagnosticEvents(): readonly DiagnosticEvent[] {
	const snapshot = diagnosticsBuffer.slice();
	diagnosticsBuffer.length = 0;
	return(snapshot);
}

const devOverride: unknown = Reflect.get(globalThis, '__KEETA_DIAGNOSTICS_DEV__');
const isDevelopmentEnv = import.meta.env.DEV || devOverride === true;

type DiagnosticsGlobal = typeof globalThis & {
	__KEETA_DIAGNOSTICS__?: {
		peek: () => readonly DiagnosticEvent[];
		drain: () => readonly DiagnosticEvent[];
	};
};

if (isDevelopmentEnv) {
	const globalObject: DiagnosticsGlobal = globalThis;
	globalObject.__KEETA_DIAGNOSTICS__ = {
		peek: getDiagnosticEventsSnapshot,
		drain: drainDiagnosticEvents
	};
}


