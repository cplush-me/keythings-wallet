import type { ChangeEvent } from 'react';
import { securityMonitor } from './security-monitor';

const DEFAULT_MAX_INPUT_LENGTH = 512;

export type SanitizeMode = 'default' | 'address' | 'note' | 'numeric';

export type SanitizeOptions = {
  preserveNewLines?: boolean;
  maxLength?: number;
  mode?: SanitizeMode;
};

const TEMPLATE_DELIMITERS = /\{\{|\}\}/g;
const SCRIPT_TAG = /<\/?\s*script[^>]*>/gi;
const EVENT_HANDLER = /on[a-z]+\s*=\s*['"][^'"]*['"]/gi;
const BACKTICK = /`/g;
const NULL_CHARACTER = String.fromCharCode(0);

function normaliseControlCharacters(value: string, preserveNewLines: boolean): string {
  let result = '';

  for (const char of value) {
    if (char === NULL_CHARACTER) {
      continue;
    }

    const code = char.charCodeAt(0);
    if (code < 32 || code === 127) {
      if (char === '\t') {
        result += ' ';
        continue;
      }

      if (preserveNewLines && char === '\n') {
        result += '\n';
      } else if (!preserveNewLines) {
        result += ' ';
      }
      continue;
    }

    result += char;
  }

  return(result);
}

function normaliseWhitespace(value: string, preserveNewLines: boolean): string {
  return(normaliseControlCharacters(value, preserveNewLines));
}

function applyMode(value: string, mode: SanitizeMode): string {
  switch (mode) {
    case 'address':
      return(value.replace(/[^A-Za-z0-9:_-]/g, ''));
    case 'numeric':
      return(value.replace(/[^0-9.,]/g, ''));
    case 'note':
      return(value);
    default:
      return(value);
  }
}

export function sanitizeUserInput(value: string, options: SanitizeOptions = {}): string {
  if (typeof value !== 'string') {
    return('');
  }

  const { preserveNewLines = false, maxLength = DEFAULT_MAX_INPUT_LENGTH, mode = 'default' } = options;

  let sanitized = value.split(NULL_CHARACTER).join('');
  sanitized = sanitized.replace(TEMPLATE_DELIMITERS, '');
  sanitized = sanitized.replace(SCRIPT_TAG, '');
  sanitized = sanitized.replace(EVENT_HANDLER, '');
  sanitized = sanitized.replace(/javascript:/gi, '');
  sanitized = sanitized.replace(BACKTICK, '');
  sanitized = sanitized.replace(/</g, '');
  sanitized = sanitized.replace(/>/g, '');
  sanitized = normaliseWhitespace(sanitized, preserveNewLines);
  sanitized = applyMode(sanitized, mode);

  if (!preserveNewLines) {
    sanitized = sanitized.replace(/\s{2,}/g, ' ');
  }

  if (sanitized.length > maxLength) {
    sanitized = sanitized.slice(0, maxLength);
  }

  return(sanitized);
}

export function sanitizeAndReportInput(value: string, context: string, options?: SanitizeOptions): string {
  const sanitized = sanitizeUserInput(value, options);

  if (!value) {
    return(sanitized);
  }

  const trimmedValue = value.trim();
  if (securityMonitor.checkSuspiciousInput(trimmedValue)) {
    securityMonitor.logEvent('malicious_input', 'high', `Suspicious input blocked in ${context}`, {
      context,
      length: Math.min(trimmedValue.length, options?.maxLength ?? DEFAULT_MAX_INPUT_LENGTH)
    });
  } else if (sanitized !== value) {
    securityMonitor.logEvent('malicious_input', 'medium', `Removed unsafe characters from ${context}`, {
      context,
      removedCharacters: value.length - sanitized.length
    });
  }

  return(sanitized);
}

export function detectAndReportFormTampering<T extends { [key: string]: unknown }>(
  original: T,
  sanitized: T,
  context: string
): boolean {
  const tamperedFields = Object.keys(sanitized).filter((key) => sanitized[key] !== original[key]);

  if (tamperedFields.length > 0) {
    securityMonitor.logEvent('unauthorized_access', 'high', `Form tampering detected in ${context}`, {
      context,
      fields: tamperedFields
    });
    return(true);
  }

  return(false);
}

type SecureButtonConfig = {
  label: string;
  description?: string;
  type?: string;
};

function monitorOverlay(element: HTMLButtonElement, label: string): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return(() => {});
  }

  let cancelled = false;
  let timeoutId: number | undefined;
  let overlayReported = false;

  const checkOverlay = () => {
    if (cancelled || !element.isConnected) {
      return;
    }

    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      timeoutId = window.setTimeout(checkOverlay, 1500);
      return;
    }

    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const topElement = document.elementFromPoint(centerX, centerY);

    if (topElement && topElement !== element && !element.contains(topElement)) {
      if (!overlayReported) {
        overlayReported = true;
        element.dataset.securityOverlayDetected = 'true';
        securityMonitor.logEvent('suspicious_activity', 'medium', 'Overlay detected over secure action button', {
          label,
          overlayTag: topElement.tagName
        });
      }
    } else if (overlayReported) {
      overlayReported = false;
      delete element.dataset.securityOverlayDetected;
    }

    timeoutId = window.setTimeout(checkOverlay, 1500);
  };

  timeoutId = window.setTimeout(checkOverlay, 1500);

  return(() => {
    cancelled = true;
    if (typeof window !== 'undefined' && timeoutId) {
      window.clearTimeout(timeoutId);
    }
  });
}

export function enforceActionButtonSecurity(element: HTMLButtonElement, config: SecureButtonConfig): () => void {
  const { label, description = '', type = 'button' } = config;

  // Disable aggressive tampering detection in development mode
  // React's Fast Refresh and hot module replacement trigger false positives
  const IS_DEVELOPMENT = process.env.NODE_ENV !== 'production';

  if (IS_DEVELOPMENT) {
    // In development, just return a no-op cleanup function
    return(() => {});
  }

  let tamperDetected = false;
  let isCleaningUp = false;

  const handleTamper = (reason: string, extra?: { [key: string]: unknown }) => {
    if (tamperDetected || isCleaningUp) {
      return;
    }
    tamperDetected = true;
    element.dataset.securityTampered = 'true';
    element.setAttribute('aria-disabled', 'true');
    element.disabled = true;
    securityMonitor.logEvent('unauthorized_access', 'high', `Secure action button tampering detected: ${reason}`, {
      label,
      description: description || undefined,
      ...extra
    });
  };

  // Add debounce to prevent race conditions when React re-renders
  let debounceTimer: number | undefined;

  const observer = new MutationObserver(() => {
    if (isCleaningUp) {
      return;
    }

    if (!element.isConnected) {
      handleTamper('button detached from DOM');
      observer.disconnect();
      return;
    }

    // Debounce validation to prevent race conditions during prop updates
    if (debounceTimer) {
      window.clearTimeout(debounceTimer);
    }

    debounceTimer = window.setTimeout(() => {
      if (isCleaningUp) {
        return;
      }

      const currentLabel = element.querySelector('.action-btn__label')?.textContent?.trim() ?? '';
      const currentDescription = element.querySelector('.action-btn__description')?.textContent?.trim() ?? '';
      const currentType = element.getAttribute('type') ?? 'submit';

      if (currentLabel !== label.trim()) {
        handleTamper('label mismatch', { currentLabel });
        return;
      }

      if (currentDescription !== description.trim()) {
        handleTamper('description mismatch', { currentDescription });
        return;
      }

      if (currentType !== type) {
        handleTamper('button type mutated', { currentType });
      }
    }, 50); // 50ms debounce to allow React to complete updates
  });

  observer.observe(element, { attributes: true, attributeFilter: ['type'], childList: true, subtree: true });

  const overlayCleanup = monitorOverlay(element, label);

  return(() => {
    isCleaningUp = true;
    if (debounceTimer) {
      window.clearTimeout(debounceTimer);
    }
    observer.disconnect();
    overlayCleanup();
  });
}

export function createSanitizedChangeHandler<
  T extends HTMLInputElement | HTMLTextAreaElement,
  State extends { [key: string]: unknown }
>(
  field: keyof State & string,
  context: string,
  setState: (updater: (prev: State) => State) => void,
  clearError?: () => void,
  options?: SanitizeOptions
): (event: ChangeEvent<T>) => void {
  return((event: ChangeEvent<T>) => {
    const sanitized = sanitizeAndReportInput(event.target.value, `${context}.${field}`, options);
    if (sanitized !== event.target.value) {
      event.target.value = sanitized;
    }

    setState((prev) => ({ ...prev, [field]: sanitized }));

    if (clearError) {
      clearError();
    }
  });
}
