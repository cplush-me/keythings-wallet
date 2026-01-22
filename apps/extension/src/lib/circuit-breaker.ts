/* eslint-disable @typescript-eslint/no-deprecated */
import { secureLogger } from './secure-logger';

const IS_DEVELOPMENT = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'dev';

export interface CircuitBreakerState {
	isOpen: boolean;
	failureCount: number;
	lastFailureTime: number;
	nextAttemptTime: number;
}

export interface CircuitBreakerOptions {
	failureThreshold: number;
	recoveryTimeout: number;
	monitoringPeriod: number;
	halfOpenMaxCalls: number;
}

/**
 * Circuit Breaker implementation to prevent API request flooding
 *
 * @deprecated Use CircuitBreakerService from circuit-breaker-effect.ts instead
 * @example
 * // New Effect-based usage
 * const circuitBreaker = yield* CircuitBreakerService;
 * yield* circuitBreaker.canExecute();
 *
 * // Legacy class usage (deprecated)
 * const breaker = new CircuitBreaker('name');
 * breaker.canExecute();
 */
export class CircuitBreaker {
	private state: CircuitBreakerState = {
		isOpen: false,
		failureCount: 0,
		lastFailureTime: 0,
		nextAttemptTime: 0
	};

	private readonly options: CircuitBreakerOptions;
	private readonly name: string;

	constructor(name: string, options: Partial<CircuitBreakerOptions> = {}) {
		this.name = name;
		this.options = {
			failureThreshold: 5, // Open circuit after 5 failures
			recoveryTimeout: 30000, // 30 seconds before attempting recovery
			monitoringPeriod: 60000, // Reset failure count every 60 seconds
			halfOpenMaxCalls: 3, // Allow max 3 calls in half-open state
			...options
		};
	}

	/**
   * Check if the circuit breaker allows the operation
   */
	canExecute(): boolean {
		const now = Date.now();

		// If circuit is closed, allow execution
		if (!this.state.isOpen) {
			return(true);
		}

		// If circuit is open, check if we should attempt recovery
		if (this.state.isOpen && now >= this.state.nextAttemptTime) {
			this.state.isOpen = false;
			this.state.failureCount = 0;
			secureLogger.debug(`Circuit breaker ${this.name} attempting recovery`);
			return(true);
		}

		return(false);
	}

	/**
   * Record a successful operation
   */
	onSuccess(): void {
		if (this.state.isOpen) {
			this.state.isOpen = false;
			this.state.failureCount = 0;
			secureLogger.debug(`Circuit breaker ${this.name} closed after success`);
		}
	}

	/**
   * Record a failed operation
   */
	onFailure(): void {
		const now = Date.now();
		this.state.failureCount++;
		this.state.lastFailureTime = now;

		// Check if we should open the circuit
		if (this.state.failureCount >= this.options.failureThreshold) {
			this.state.isOpen = true;
			this.state.nextAttemptTime = now + this.options.recoveryTimeout;
			secureLogger.warn(`Circuit breaker ${this.name} opened due to ${this.state.failureCount} failures`);
		}
	}

	/**
   * Get current state for monitoring
   */
	getState(): CircuitBreakerState {
		return({ ...this.state });
	}

	/**
   * Reset the circuit breaker
   */
	reset(): void {
		this.state = {
			isOpen: false,
			failureCount: 0,
			lastFailureTime: 0,
			nextAttemptTime: 0
		};
		secureLogger.debug(`Circuit breaker ${this.name} reset`);
	}
}

/**
 * Request throttler to limit concurrent API calls
 *
 * @deprecated Use RequestThrottlerService from circuit-breaker-effect.ts instead
 */
export class RequestThrottler {
	private readonly maxConcurrent: number;
	private readonly queue: (() => void)[] = [];
	private activeCount = 0;

	constructor(maxConcurrent: number = 3) {
		this.maxConcurrent = maxConcurrent;
	}

	/**
   * Execute a request with throttling
   */
	async execute<T>(request: () => Promise<T>): Promise<T> {
		return(await new Promise((resolve, reject) => {
			const executeRequest = async () => {
				this.activeCount++;
				try {
					const result = await request();
					resolve(result);
				} catch (error) {
					reject(error instanceof Error ? error : new Error(String(error)));
				} finally {
					this.activeCount--;
					this.processQueue();
				}
			};

			if (this.activeCount < this.maxConcurrent) {
				void executeRequest();
			} else {
				this.queue.push(executeRequest);
			}
		}));
	}

	private processQueue(): void {
		if (this.queue.length > 0 && this.activeCount < this.maxConcurrent) {
			const nextRequest = this.queue.shift();
			if (nextRequest) {
				nextRequest();
			}
		}
	}

	/**
   * Get current queue status
   */
	getStatus(): { active: number; queued: number; maxConcurrent: number } {
		return({
			active: this.activeCount,
			queued: this.queue.length,
			maxConcurrent: this.maxConcurrent
		});
	}
}

/**
 * Global circuit breakers for different API endpoints
 */
export const keetaApiCircuitBreaker = new CircuitBreaker('keeta-api', {
	failureThreshold: 3,
	recoveryTimeout: 15000, // 15 seconds
	monitoringPeriod: 30000, // 30 seconds
	halfOpenMaxCalls: 2
});

export const keetaRequestThrottler = new RequestThrottler(1);

/**
 * Reset the circuit breaker (useful for debugging or manual recovery)
 */
export function resetKeetaCircuitBreaker(): void {
	keetaApiCircuitBreaker.reset();
}

type KeetaDebugWindow = typeof window & {
	resetKeetaCircuitBreaker?: typeof resetKeetaCircuitBreaker;
	keetaApiCircuitBreaker?: typeof keetaApiCircuitBreaker;
	keetaRequestThrottler?: typeof keetaRequestThrottler;
};

// Expose circuit breaker utilities globally for debugging
if (IS_DEVELOPMENT && typeof window !== 'undefined') {
	const debugWindow: KeetaDebugWindow = window;
	debugWindow.resetKeetaCircuitBreaker = resetKeetaCircuitBreaker;
	debugWindow.keetaApiCircuitBreaker = keetaApiCircuitBreaker;
	debugWindow.keetaRequestThrottler = keetaRequestThrottler;
}

// ============================================================================
// Effect-TS Exports (for backward compatibility)
// ============================================================================

export type { CircuitBreakerService } from './circuit-breaker-effect';
export type { RequestThrottlerService } from './circuit-breaker-effect';

/**
 * Enhanced network error handler with circuit breaker integration
 */
export class EnhancedNetworkErrorHandler {
	/**
   * Check if error indicates resource exhaustion
   */
	static isResourceExhaustionError(error: unknown): boolean {
		const msg = this.getErrorMessage(error).toLowerCase();
		return(msg.includes('err_insufficient_resources') ||
           msg.includes('err_too_many_requests') ||
           msg.includes('err_connection_reset') ||
           msg.includes('request throttled') ||
           msg.includes('429') ||
           msg.includes('too many requests') ||
           msg.includes('throttled'));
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
   * Sanitize error message to prevent logging sensitive data
   */
	private static sanitizeErrorMessage(errorMessage: string): string {
		// Remove potential mnemonic phrases (12-24 words)
		const mnemonicPattern = /[a-z]+(?:[,\s]+[a-z]+){11,23}/gi;
		let sanitized = errorMessage.replace(mnemonicPattern, (match) => {
			const words = match.split(/[\s,]+/).filter(Boolean);
			if (words.length >= 12 && words.length <= 24) {
				return('[REDACTED: mnemonic phrase]');
			}
			return(match);
		});

		// Remove potential private keys (long hex strings)
		const privateKeyPattern = /\b[a-fA-F0-9]{64,}\b/g;
		sanitized = sanitized.replace(privateKeyPattern, '[REDACTED: private key]');

		// Remove potential seed phrases or other sensitive data
		const sensitivePattern = /\[REDACTED: [^\]]+\]/g;
		if (sensitivePattern.test(sanitized)) {
			return('[REDACTED: sensitive data detected]');
		}

		return(sanitized);
	}

	/**
   * Handle API request with circuit breaker and throttling
   */
	static async executeWithProtection<T>(
		request: () => Promise<T>,
		fallback: () => T,
		context: string = 'api-request'
	): Promise<T> {
		// Check circuit breaker
		if (!keetaApiCircuitBreaker.canExecute()) {
			secureLogger.warn(`Circuit breaker is open, using fallback for ${context}`);
			return(fallback());
		}

		try {
			// Execute with throttling
			const result = await keetaRequestThrottler.execute(request);
			keetaApiCircuitBreaker.onSuccess();
			return(result);
		} catch (error) {
			keetaApiCircuitBreaker.onFailure();

			const errorMessage = this.getErrorMessage(error);
			// Sanitize error message to prevent logging sensitive data
			const sanitizedMessage = this.sanitizeErrorMessage(errorMessage);
			secureLogger.error(`API request failed for ${context}: ${sanitizedMessage}`);

			// If it's a resource exhaustion error, use fallback immediately
			if (this.isResourceExhaustionError(error)) {
				secureLogger.warn(`Resource exhaustion detected, using fallback for ${context}`);
				return(fallback());
			}

			throw(error);
		}
	}
}

