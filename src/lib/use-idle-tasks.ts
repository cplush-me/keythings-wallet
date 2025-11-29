/**
 * Utility for processing tasks in chunks during idle time
 * Uses requestIdleCallback when available, falls back to setTimeout
 */

type IdleTask<T> = () => T;

interface IdleTaskOptions {
  chunkSize?: number;
  timeout?: number;
}

/**
 * Process an array in chunks during idle time
 * @param items Array to process
 * @param chunkSize Number of items to process per chunk
 * @param processor Function to process each chunk
 * @param options Additional options
 */
export function scheduleChunks<T, R>(
  items: T[],
  chunkSize: number,
  processor: (chunk: T[]) => R,
  options: IdleTaskOptions = {}
): Promise<R[]> {
  return(new Promise((resolve, reject) => {
    const results: R[] = [];
    let index = 0;
    const { timeout = 5000 } = options;
    let scheduleNext: (() => void) | null = null;

    const processChunk = (deadline?: IdleDeadline) => {
      const startTime = Date.now();

      while (index < items.length) {
        // Check if we have time left (idle callback) or timeout (setTimeout fallback)
        if (deadline) {
          if (deadline.timeRemaining() <= 0 && !deadline.didTimeout) {
            // No time left, schedule next chunk
            scheduleNext?.();
            return;
          }
        } else {
          // Fallback: check elapsed time (max 50ms per chunk)
          if (Date.now() - startTime > 50) {
            scheduleNext?.();
            return;
          }
        }

        const chunk = items.slice(index, index + chunkSize);
        if (chunk.length === 0) {break;}

        try {
          const result = processor(chunk);
          results.push(result);
          index += chunkSize;
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
          return;
        }
      }

      // All items processed
      resolve(results);
    };

    scheduleNext = () => {
      if (typeof requestIdleCallback !== 'undefined') {
        requestIdleCallback(processChunk, { timeout });
      } else {
        // Fallback for browsers without requestIdleCallback
        setTimeout(() => {
          processChunk();
        }, 0);
      }
    };

    // Start processing
    scheduleNext();
  }));
}

/**
 * React hook for processing tasks during idle time
 */
export function useIdleTasks() {
  const scheduleTask = <T>(task: IdleTask<T>, options: IdleTaskOptions = {}): Promise<T> => {
    return(new Promise((resolve, reject) => {
      const { timeout = 5000 } = options;

      const runTask = (deadline?: IdleDeadline) => {
        try {
          if (deadline && deadline.timeRemaining() <= 0 && !deadline.didTimeout) {
            // No time left, try again
            scheduleTask(task, options).then(resolve).catch((error: unknown) => reject(error instanceof Error ? error : new Error(String(error))));
            return;
          }

          const result = task();
          resolve(result);
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      };

      if (typeof requestIdleCallback !== 'undefined') {
        requestIdleCallback(runTask, { timeout });
      } else {
        setTimeout(() => {
          runTask();
        }, 0);
      }
    }));
  };

  return({ scheduleTask });
}



