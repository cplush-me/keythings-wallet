import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export type SlideDirection = 'forward' | 'backward';

export const SLIDING_PANEL_TRANSITION_DURATION = 240;

type TransitionContext<T> = {
  current: T;
  next: T;
  defaultDirection: SlideDirection;
};

type UseSlidingPanelsOptions<T> = {
  /** Initial active item for the sliding stage */
  initial: T;
  /** Ordered list used to infer default direction when transitioning */
  order?: readonly T[];
  /** Duration of the animation in milliseconds. Defaults to 240ms. */
  duration?: number;
};

type GoToOptions<T> = {
  /** Override or compute the direction for the upcoming transition */
  direction?:
    | SlideDirection
    | ((context: TransitionContext<T>) => SlideDirection);
  /**
   * Callback invoked right before the transition state updates. Useful for
   * synchronising additional state like breadcrumbs or analytics.
   */
  onTransitionStart?: (context: TransitionContext<T> & { direction: SlideDirection }) => void;
  /** Override the duration for this specific transition */
  duration?: number;
};

type UseSlidingPanelsResult<T> = {
  active: T;
  previous: T | null;
  direction: SlideDirection;
  animating: boolean;
  /**
   * Triggers a transition to the provided item. Returns true when the active
   * item actually changes.
   */
  goTo: (next: T, options?: GoToOptions<T>) => boolean;
  /** Duration of the transition in milliseconds. */
  transitionDuration: number;
  /** Schedule a callback to run once the transition animation has completed. */
  scheduleAfterTransition: (callback: () => void) => () => void;
  /** Whether the current transition is instant (duration: 0) */
  isInstant: boolean;
};

function resolveDirection<T>(
  context: TransitionContext<T>,
  options?: GoToOptions<T>,
): SlideDirection {
  if (!options?.direction) {
    return context.defaultDirection;
  }

  if (typeof options.direction === 'function') {
    return options.direction(context);
  }

  return options.direction;
}

export function useSlidingPanels<T>(options: UseSlidingPanelsOptions<T>): UseSlidingPanelsResult<T> {
  const { initial, order, duration = SLIDING_PANEL_TRANSITION_DURATION } = options;
  const [active, setActive] = useState<T>(initial);
  const [previous, setPrevious] = useState<T | null>(null);
  const [direction, setDirection] = useState<SlideDirection>('forward');
  const [animating, setAnimating] = useState(false);
  const [isInstant, setIsInstant] = useState(false);

  const transitionTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const postTransitionTimeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const orderedItems = useMemo(() => order ?? [], [order]);

  const getDefaultDirection = useCallback(
    (current: T, next: T): SlideDirection => {
      if (orderedItems.length === 0) {
        return 'forward';
      }

      const currentIndex = orderedItems.indexOf(current);
      const nextIndex = orderedItems.indexOf(next);

      if (currentIndex === -1 || nextIndex === -1) {
        return 'forward';
      }

      return nextIndex >= currentIndex ? 'forward' : 'backward';
    },
    [orderedItems],
  );

  const clearTransitionTimeout = useCallback(() => {
    if (transitionTimeoutRef.current) {
      clearTimeout(transitionTimeoutRef.current);
      transitionTimeoutRef.current = null;
    }
  }, []);

  const clearPostTransitionTimeouts = useCallback(() => {
    if (postTransitionTimeoutsRef.current.length === 0) {
      return;
    }

    postTransitionTimeoutsRef.current.forEach(clearTimeout);
    postTransitionTimeoutsRef.current = [];
  }, []);

  const goTo = useCallback(
    (next: T, goToOptions?: GoToOptions<T>) => {
      let changed = false;

      setActive((current) => {
        if (current === next) {
          return current;
        }

        changed = true;

        const context: TransitionContext<T> = {
          current,
          next,
          defaultDirection: getDefaultDirection(current, next),
        };

        const resolvedDirection = resolveDirection(context, goToOptions);

        goToOptions?.onTransitionStart?.({ ...context, direction: resolvedDirection });

        setDirection(resolvedDirection);
        
        const transitionDuration = goToOptions?.duration ?? duration;
        
        // Special case: duration 0 means instant transition with no animation
        if (transitionDuration === 0) {
          setPrevious(null);
          setAnimating(false);
          setIsInstant(true);
          clearTransitionTimeout();
        } else {
          setPrevious(current);
          setAnimating(true);
          setIsInstant(false);
          clearTransitionTimeout();
          transitionTimeoutRef.current = setTimeout(() => {
            setPrevious(null);
            setAnimating(false);
            setIsInstant(false);
            transitionTimeoutRef.current = null;
          }, transitionDuration);
        }

        return next;
      });

      return changed;
    },
    [clearTransitionTimeout, duration, getDefaultDirection],
  );

  const scheduleAfterTransition = useCallback(
    (callback: () => void) => {
      const timer = setTimeout(() => {
        callback();
        postTransitionTimeoutsRef.current = postTransitionTimeoutsRef.current.filter((ref) => ref !== timer);
      }, duration);

      postTransitionTimeoutsRef.current.push(timer);

      return () => {
        clearTimeout(timer);
        postTransitionTimeoutsRef.current = postTransitionTimeoutsRef.current.filter((ref) => ref !== timer);
      };
    },
    [duration],
  );

  useEffect(
    () => () => {
      clearTransitionTimeout();
      clearPostTransitionTimeouts();
    },
    [clearPostTransitionTimeouts, clearTransitionTimeout],
  );

  return {
    active,
    previous,
    direction,
    animating,
    goTo,
    transitionDuration: duration,
    scheduleAfterTransition,
    isInstant,
  };
}

