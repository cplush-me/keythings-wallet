import React, { useLayoutEffect, useRef } from 'react';

export type AutoFitTextProps = {
  children: React.ReactNode;
  className?: string;
  /**
   * Minimum scale factor relative to the computed font size.
   * For example, 0.7 allows shrinking text down to 70% of the base size.
   */
  minScale?: number;
};

/**
 * AutoFitText
 *
 * Utility span that progressively reduces its font size until the content
 * fits on a single line within its parent container.
 *
 * - Reads the computed font-size from CSS as the starting point
 * - Shrinks in small steps down to minScale
 * - Ensures content stays on one logical row (no wrapping or overflow)
 */
const AutoFitText: React.FC<AutoFitTextProps> = ({ children, className, minScale = 0.7 }) => {
  const spanRef = useRef<HTMLSpanElement | null>(null);

  useLayoutEffect(() => {
    const el = spanRef.current;
    if (!el || typeof window === 'undefined') return;

    const parent = el.parentElement;
    if (!parent) return;

    const computed = window.getComputedStyle(el);
    const baseFontSize = parseFloat(computed.fontSize || '0');
    if (!baseFontSize || !Number.isFinite(baseFontSize)) {
      return;
    }

    const maxWidth = parent.clientWidth;
    if (!maxWidth) return;

    // Reset to base size before measuring
    let currentSize = baseFontSize;
    const minFontSize = Math.max(8, baseFontSize * minScale);

    el.style.whiteSpace = 'nowrap';
    el.style.display = 'inline-block';
    el.style.maxWidth = '100%';
    el.style.fontSize = `${currentSize}px`;

    // If it already fits, no need to shrink
    if (el.scrollWidth <= maxWidth) {
      return;
    }

    // Progressive shrink until it fits or we hit the minimum font size
    let guard = 0;
    while (currentSize > minFontSize && el.scrollWidth > maxWidth && guard < 40) {
      currentSize -= 0.5;
      el.style.fontSize = `${currentSize}px`;
      guard += 1;
    }
  }, [children, minScale]);

  const title = typeof children === 'string' ? children : undefined;

  return (
    <span ref={spanRef} className={className} title={title}>
      {children}
    </span>
  );
};

export default AutoFitText;
