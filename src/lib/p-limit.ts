/**
 * Simple concurrency limiter for async operations
 */
export function pLimit<T>(
  concurrency: number,
  items: T[],
  fn: (item: T) => Promise<unknown>
): Promise<void> {
  return(new Promise((resolve, reject) => {
    let running = 0;
    let index = 0;
    const errors: unknown[] = [];

    const runNext = () => {
      while (running < concurrency && index < items.length) {
        const item = items[index++];
        running++;

        fn(item)
          .then(() => {
            running--;
            runNext();
          })
          .catch((error: unknown) => {
            errors.push(error);
            running--;
            runNext();
          });
      }

      if (running === 0 && index >= items.length) {
        if (errors.length > 0) {
          reject(new Error(`Failed ${errors.length} operations`));
        } else {
          resolve();
        }
      }
    };

    runNext();
  }));
}



