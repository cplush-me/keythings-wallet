const isRuntimeMessagingAvailable =
  typeof chrome !== 'undefined' && typeof chrome.runtime?.sendMessage === 'function';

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
export function sendRuntimeMessage<Response = unknown>(message: unknown): Promise<Response | undefined> {
  return new Promise((resolve, reject) => {
    if (!isRuntimeMessagingAvailable) {
      reject(new RuntimeMessagingUnavailableError());
      return;
    }

    try {
      chrome.runtime.sendMessage(message, (response) => {
        const { lastError } = chrome.runtime;
        if (lastError) {
          reject(new Error(lastError.message));
          return;
        }
        resolve(response as Response | undefined);
      });
    } catch (error) {
      reject(error);
    }
  });
}
