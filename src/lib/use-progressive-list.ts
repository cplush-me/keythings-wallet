import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';

type ProgressiveListOptions = {
  /**
   * Number of items to render immediately. Defaults to 20.
   */
  initialCount?: number;
  /**
   * Number of additional items to reveal when the sentinel becomes visible.
   * Defaults to 12.
   */
  batchSize?: number;
  /**
   * Optional key that forces the hook to reset to the initial count when it changes.
   * Useful when a brand new dataset is received.
   */
  resetKey?: string | number | null;
  /**
   * When set to true the hook will return the full list immediately and skip
   * any virtualization logic.
   */
  disabled?: boolean;
  /**
   * Optional callback invoked whenever a load-more action is triggered.
   */
  onLoadMore?: () => void;
};

type ProgressiveListResult<T> = {
  /** Items that should currently be rendered. */
  visibleItems: T[];
  /** Whether there are additional items available beyond the visible ones. */
  hasMore: boolean;
  /**
   * Imperative helper that reveals the next batch of items. Can be used for
   * "Load more" buttons alongside the automatic intersection observer.
   */
  loadMore: () => void;
  /** Whether the list is currently revealing more items via a transition. */
  isLoadingMore: boolean;
  /**
   * Ref callback that should be attached to the scrollable container. The
   * observer will use it as the root for intersection checks when available.
   */
  containerRef: (node: HTMLDivElement | null) => void;
  /**
   * Ref callback that should be attached to a sentinel element placed after the
   * rendered items. When the sentinel enters the viewport the next batch is
   * automatically loaded.
   */
  sentinelRef: (node: HTMLDivElement | null) => void;
  /** Helper allowing consumers to forcefully dispose any active observers. */
  reset: () => void;
};

const normaliseCount = (value: number | undefined, fallback: number, minimum: number): number => {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return(fallback);
  }
  return(Math.max(minimum, Math.floor(value)));
};

export function useProgressiveList<T>(
  items: readonly T[],
  options?: ProgressiveListOptions
): ProgressiveListResult<T> {
  const initialCount = normaliseCount(options?.initialCount, 20, 0);
  const batchSize = normaliseCount(options?.batchSize, 12, 1);
  const disabled = options?.disabled ?? false;
  const resetKey = options?.resetKey ?? null;
  const onLoadMore = options?.onLoadMore;

  const itemsLength = items.length;

  const [visibleCount, setVisibleCount] = useState(() => {
    if (disabled) {
      return(itemsLength);
    }
    return(Math.min(itemsLength, initialCount));
  });

  const lastResetKeyRef = useRef<typeof resetKey>(null);

  useEffect(() => {
    if (disabled) {
      lastResetKeyRef.current = resetKey;
      setVisibleCount(itemsLength);
      return;
    }

    if (resetKey !== null && lastResetKeyRef.current !== resetKey) {
      lastResetKeyRef.current = resetKey;
      setVisibleCount(Math.min(itemsLength, initialCount));
      return;
    }

    lastResetKeyRef.current = resetKey;

    setVisibleCount((prev) => {
      if (itemsLength === 0) {
        return(0);
      }
      if (prev === 0) {
        return(Math.min(itemsLength, initialCount));
      }
      if (prev > itemsLength) {
        return(itemsLength);
      }
      return(prev);
    });
  }, [disabled, initialCount, itemsLength, resetKey]);

  const [isLoadingMore, startTransition] = useTransition();

  const hasMore = !disabled && visibleCount < itemsLength;

  const loadMore = useCallback(() => {
    if (!hasMore || disabled) {
      return;
    }

    onLoadMore?.();
    startTransition(() => {
      setVisibleCount((prev) => Math.min(itemsLength, prev + batchSize));
    });
  }, [batchSize, disabled, hasMore, itemsLength, onLoadMore]);

  const visibleItems = useMemo(() => {
    if (disabled) {
      return(items.slice());
    }
    return(items.slice(0, visibleCount));
  }, [disabled, items, visibleCount]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const [containerNode, setContainerNode] = useState<HTMLDivElement | null>(null);
  const [sentinelNode, setSentinelNode] = useState<HTMLDivElement | null>(null);

  const setContainerRef = useCallback((node: HTMLDivElement | null) => {
    containerRef.current = node;
    setContainerNode(node);
  }, []);

  const setSentinelRef = useCallback((node: HTMLDivElement | null) => {
    sentinelRef.current = node;
    setSentinelNode(node);
  }, []);

  const disconnectObserver = useCallback(() => {
    if (observerRef.current) {
      observerRef.current.disconnect();
      observerRef.current = null;
    }
  }, []);

  const reset = useCallback(() => {
    disconnectObserver();
  }, [disconnectObserver]);

  useEffect(() => {
    if (disabled || !hasMore || !sentinelNode) {
      return(disconnectObserver);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            loadMore();
            break;
          }
        }
      },
      {
        root: containerNode ?? null,
        rootMargin: '25% 0px',
        threshold: 0.1
      }
    );

    observer.observe(sentinelNode);
    observerRef.current = observer;

    return(disconnectObserver);
  }, [containerNode, disabled, disconnectObserver, hasMore, loadMore, sentinelNode]);

  useEffect(() => reset, [reset]);

  return({
    visibleItems,
    hasMore,
    loadMore,
    isLoadingMore,
    containerRef: setContainerRef,
    sentinelRef: setSentinelRef,
    reset
  });
}
