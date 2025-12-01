const isRuntimeMessagingAvailable =
  typeof chrome !== 'undefined' && typeof chrome.runtime?.sendMessage === 'function';

export interface SendRuntimeMessageOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

export class RuntimeMessagingUnavailableError extends Error {
  constructor() {
    super('chrome.runtime.sendMessage is not available in this context');
    this.name = 'RuntimeMessagingUnavailableError';
  }
}

/**
 * Send a message to the extension runtime using a Promise-based API.
 *
 * The Chrome extensions API only guarantees callback support, so this helper
 * wraps the callback form and normalises error handling. It prevents runtime
 * exceptions when the environment does not expose the messaging API and
 * ensures `chrome.runtime.lastError` is converted into a rejected promise.
 */
export function sendRuntimeMessage<Response = unknown>(
  message: unknown,
  options?: SendRuntimeMessageOptions
): Promise<Response | undefined> {
  return(new Promise((resolve, reject) => {
    if (!isRuntimeMessagingAvailable) {
      reject(new RuntimeMessagingUnavailableError());
      return;
    }

    const { timeoutMs, signal } = options ?? {};
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let settled = false;
    let abortListener: (() => void) | null = null;

    const cleanup = () => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (signal && abortListener) {
        signal.removeEventListener('abort', abortListener);
      }
    };

    const rejectOnce = (error: unknown) => {
      if (settled) {return;}
      settled = true;
      cleanup();
      if (error instanceof Error) {
        reject(error);
        return;
      }
      reject(new Error(typeof error === 'string' ? error : 'Runtime messaging failed'));
    };

    const resolveOnce = (value: Response | undefined) => {
      if (settled) {return;}
      settled = true;
      cleanup();
      resolve(value);
    };

    abortListener = () => {
      const reason: unknown = signal?.reason;
      if (reason instanceof Error) {
        rejectOnce(reason);
        return;
      }
      rejectOnce(new Error(typeof reason === 'string' ? reason : 'Runtime messaging aborted'));
    };

    if (signal) {
      if (signal.aborted) {
        abortListener();
        return;
      }
      signal.addEventListener('abort', abortListener);
    }

    if (typeof timeoutMs === 'number' && timeoutMs > 0) {
      timeoutId = setTimeout(() => {
        rejectOnce(new Error('Timed out waiting for chrome.runtime.sendMessage'));
      }, timeoutMs);
    }

    try {
      chrome.runtime.sendMessage(message, (response) => {
        const runtime = typeof chrome !== 'undefined' ? chrome.runtime : undefined;
        if (!runtime) {
          rejectOnce(new RuntimeMessagingUnavailableError());
          return;
        }
        const { lastError } = runtime;
        if (lastError) {
          rejectOnce(new Error(lastError.message));
          return;
        }
        resolveOnce(response as Response | undefined);
      });
    } catch (error) {
      rejectOnce(error);
    }
  }));
}
