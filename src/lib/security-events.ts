import type { SessionControlRequest, SessionControlResponse } from './session-types';

export const recordSecurityEvent = async (
  event: string,
  details?: { [key: string]: unknown }
): Promise<void> => {
  if (!event || typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    return;
  }

  const message: SessionControlRequest = {
    type: 'keeta:session:record-event',
    event,
    details
  };

  await new Promise<void>((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (_ignoreResponse: SessionControlResponse) => {
        resolve();
      });
    } catch {
      if (process.env.NODE_ENV !== 'production') {
        // Silently ignore security event recording errors in development
      }
      resolve();
    }
  });
};
