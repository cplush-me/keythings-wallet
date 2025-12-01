import type { ZodType } from 'zod';
import { secureLogger } from './secure-logger';

type ParseSuccess<T> = {
  success: true;
  data: T;
};

type ParseFailure = {
  success: false;
  error: Error;
};

export type SafeJsonParseResult<T> = ParseSuccess<T> | ParseFailure;

const createJsonReplacer = () => {
  const seen = new WeakSet<object>();

  return((_key: string, value: unknown): unknown => {
    if (typeof value === 'bigint') {
      return(value.toString());
    }

    if (value instanceof Date) {
      return(value.toISOString());
    }

    if (value instanceof Map) {
      return(Object.fromEntries(value));
    }

    if (value instanceof Set) {
      return(Array.from(value));
    }

    if (typeof value === 'object' && value !== null) {
      if (seen.has(value)) {
        return('[Circular]');
      }
      seen.add(value);
    }

    return(value);
  });
};

export function safeParseJson<T>(raw: string, schema: ZodType<T>, context: string): SafeJsonParseResult<T> {
  let parsed: unknown;
  try {
    // eslint-disable-next-line no-restricted-syntax -- This is the safe wrapper function that validates with Zod
    parsed = JSON.parse(raw);
  } catch (error) {
    const parseError = error instanceof Error ? error : new Error('Invalid JSON payload');
    secureLogger.warn(`${context}: failed to parse JSON`, parseError);
    return({ success: false, error: parseError });
  }

  const validation = schema.safeParse(parsed);
  if (!validation.success) {
    const validationError = new Error(validation.error.message);
    secureLogger.warn(`${context}: failed to validate parsed JSON`, {
      issues: validation.error.issues
    });
    return({ success: false, error: validationError });
  }

  return({ success: true, data: validation.data });
}

/**
 * Simple safe JSON parsing without Zod validation.
 * Use this for basic JSON parsing when you don't need schema validation.
 *
 * @param raw - The JSON string to parse
 * @returns The parsed object or null if parsing fails
 */
export function safeParseJsonSimple(raw: string): unknown {
  try {
    // eslint-disable-next-line no-restricted-syntax -- This is the safe wrapper function
    return(JSON.parse(raw));
  } catch (error) {
    secureLogger.warn('safeParseJsonSimple: failed to parse JSON', error);
    return(null);
  }
}

/**
 * Safely serialize an object to ensure it's JSON-serializable.
 * This is useful for removing non-serializable objects (like SDK instances)
 * and ensuring data can be sent across message boundaries.
 *
 * @param obj - The object to serialize
 * @param context - Context for logging
 * @returns The serialized object or null if serialization fails
 */
export function safeSerialize(obj: unknown, context: string): unknown | null {
  try {
    let serialized: unknown;
    // eslint-disable-next-line no-restricted-syntax -- This is the safe wrapper that ensures serializability
    serialized = JSON.parse(JSON.stringify(obj, createJsonReplacer()));
    return(serialized);
  } catch (error) {
    secureLogger.error(`${context}: Failed to serialize object`, error);
    return(null);
  }
}
