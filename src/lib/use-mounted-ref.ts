import { useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';

/**
 * Tracks whether the component is currently mounted.
 *
 * Useful for guarding asynchronous state updates that might resolve
 * after the component has been unmounted to avoid memory leaks and
 * React warnings.
 */
export const useMountedRef = (): MutableRefObject<boolean> => {
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return(() => {
      mountedRef.current = false;
    });
  }, []);

  return(mountedRef);
};
