import { Cause, Logger } from 'effect';
import { secureLogger } from './secure-logger';

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

export const secureLoggerEffect = Logger.make(({ logLevel, message, cause }) => {
	if (logLevel._tag === 'None') {
		return;
	}

	const logMessage = typeof message === 'string' ? message : 'Effect log';
	const metadata: unknown[] = [];

	if (!IS_PRODUCTION && typeof message !== 'string') {
		metadata.push({ message });
	}

	if (!Cause.isEmpty(cause) && (!IS_PRODUCTION || logLevel._tag === 'Error' || logLevel._tag === 'Fatal')) {
		metadata.push({ cause: Cause.pretty(cause) });
	}

	switch (logLevel._tag) {
		case 'Trace':
		case 'Debug':
			secureLogger.debug(logMessage, ...metadata);
			return;
		case 'Info':
			secureLogger.info(logMessage, ...metadata);
			return;
		case 'Warning':
			secureLogger.warn(logMessage, ...metadata);
			return;
		case 'Error':
		case 'Fatal':
			secureLogger.error(logMessage, ...metadata);
			return;
		default:
			secureLogger.info(logMessage, ...metadata);
	}
});

export const secureLoggerLayer = Logger.replace(Logger.defaultLogger, secureLoggerEffect);
