/* eslint-disable @typescript-eslint/no-deprecated */
import { secureLogger } from './secure-logger';

export interface NetworkErrorInfo {
	isNetworkError: boolean;
	isRetryable: boolean;
	suggestedAction: string;
	errorCode?: string;
}

/**
 * Network Error Handler for Keeta API connectivity issues
 *
 * @deprecated Use retryNetworkEffect from network-error-handler-effect.ts instead
 *
 * This utility helps identify and handle network-related errors
 * that occur when connecting to Keeta API endpoints.
 */
export class NetworkErrorHandler {
	private static readonly RETRYABLE_ERRORS = [
		'Failed to fetch',
		'NetworkError',
		'TypeError: Failed to fetch',
		'ERR_NETWORK',
		'ERR_INTERNET_DISCONNECTED',
		'ERR_CONNECTION_REFUSED',
		'ERR_CONNECTION_TIMED_OUT',
		'ERR_NAME_NOT_RESOLVED'
	];

	private static readonly API_ENDPOINTS = [
		'rep2.test.network.api.keeta.com',
		'api.keeta.com',
		'keeta.network'
	];

	/**
   * Analyze an error to determine if it's a network connectivity issue
   */
	static analyzeError(error: unknown): NetworkErrorInfo {
		const errorMessage = this.getErrorMessage(error);
		const isNetworkError = this.isNetworkError(errorMessage);
		const isRetryable = this.isRetryableError(errorMessage);

		let suggestedAction = 'Please check your internet connection and try again.';

		if (this.isAPIEndpointError(errorMessage)) {
			suggestedAction = 'The Keeta test network may be experiencing issues. Please try again later or switch to main network.';
		} else if (isNetworkError) {
			suggestedAction = 'Network connectivity issue detected. Please check your internet connection.';
		}

		return({
			isNetworkError,
			isRetryable,
			suggestedAction,
			errorCode: this.extractErrorCode(errorMessage)
		});
	}

	/**
   * Check if the error is related to network connectivity
   */
	static isNetworkError(errorMessage: string): boolean {
		return(this.RETRYABLE_ERRORS.some(pattern =>
			errorMessage.toLowerCase().includes(pattern.toLowerCase())
		));
	}

	/**
   * Check if the error is retryable
   */
	static isRetryableError(errorMessage: string): boolean {
		return(this.isNetworkError(errorMessage));
	}

	/**
   * Check if the error is related to Keeta API endpoints
   */
	static isAPIEndpointError(errorMessage: string): boolean {
		return(this.API_ENDPOINTS.some(endpoint =>
			errorMessage.includes(endpoint)
		));
	}

	/**
   * Extract error code from error message
   */
	static extractErrorCode(errorMessage: string): string | undefined {
		const match = errorMessage.match(/ERR_[\w_]+/);
		return(match ? match[0] : undefined);
	}

	/**
   * Get error message from various error types
   */
	private static getErrorMessage(error: unknown): string {
		if (error instanceof Error) {
			return(error.message);
		}
		if (typeof error === 'string') {
			return(error);
		}
		if (error && typeof error === 'object' && 'message' in error) {
			return(String(error.message));
		}
		return(String(error));
	}

	/**
   * Log network error with context
   */
	static logNetworkError(error: unknown, context: string): void {
		const errorInfo = this.analyzeError(error);

		secureLogger.error('Network error detected', {
			context,
			error: this.getErrorMessage(error),
			isNetworkError: errorInfo.isNetworkError,
			isRetryable: errorInfo.isRetryable,
			errorCode: errorInfo.errorCode,
			suggestedAction: errorInfo.suggestedAction
		});
	}

	/**
   * Get user-friendly error message
   */
	static getUserFriendlyMessage(error: unknown): string {
		const errorInfo = this.analyzeError(error);
		return(errorInfo.suggestedAction);
	}

	/**
   * Check if we should retry the operation
   */
	static shouldRetry(error: unknown, attemptCount: number, maxRetries: number = 3): boolean {
		if (attemptCount >= maxRetries) {
			return(false);
		}

		const errorInfo = this.analyzeError(error);
		return(errorInfo.isRetryable);
	}

	/**
   * Calculate retry delay with exponential backoff
   */
	static getRetryDelay(attemptCount: number, baseDelay: number = 1000): number {
		return(Math.min(baseDelay * Math.pow(2, attemptCount), 10000)); // Max 10 seconds
	}
}

/**
 * Retry utility for network operations
 */
export async function retryNetworkOperation<T>(
	operation: () => Promise<T>,
	maxRetries: number = 3,
	baseDelay: number = 1000
): Promise<T> {
	let lastError: unknown;

	for (let attempt = 0; attempt <= maxRetries; attempt++) {
		try {
			return(await operation());
		} catch (error) {
			lastError = error;

			if (attempt === maxRetries || !NetworkErrorHandler.shouldRetry(error, attempt, maxRetries)) {
				break;
			}

			const delay = NetworkErrorHandler.getRetryDelay(attempt, baseDelay);
			secureLogger.debug(`Retrying network operation in ${delay}ms (attempt ${attempt + 1}/${maxRetries + 1})`);

			await new Promise(resolve => setTimeout(resolve, delay));
		}
	}

	throw(lastError);
}

/**
 * Network status checker
 */
export class NetworkStatusChecker {
	private static readonly CHECK_INTERVAL = 30000; // 30 seconds
	private static isOnline = navigator.onLine;
	private static listeners = new Set<(isOnline: boolean) => void>();
	private static initialized = false;
	private static readonly handleOnline = (): void => {
		NetworkStatusChecker.isOnline = true;
		NetworkStatusChecker.notifyListeners(true);
	};

	private static readonly handleOffline = (): void => {
		NetworkStatusChecker.isOnline = false;
		NetworkStatusChecker.notifyListeners(false);
	};

	static init(): void {
		if (this.initialized) {
			return;
		}

		window.addEventListener('online', this.handleOnline);
		window.addEventListener('offline', this.handleOffline);

		this.initialized = true;
	}

	static isNetworkOnline(): boolean {
		return(this.isOnline);
	}

	static addListener(listener: (isOnline: boolean) => void): () => void {
		this.listeners.add(listener);
		return(() => this.listeners.delete(listener));
	}

	private static notifyListeners(isOnline: boolean): void {
		this.listeners.forEach(listener => {
			try {
				listener(isOnline);
			} catch (error) {
				secureLogger.error('Error in network status listener', { error });
			}
		});
	}
}

// ============================================================================
// Effect-TS Exports (for backward compatibility)
// ============================================================================

export {
	retryNetworkEffect,
	retryNetworkOperationEffect,
	buildNetworkRetrySchedule
} from './network-error-handler-effect';

