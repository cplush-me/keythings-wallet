import { useEffect, type RefObject } from 'react';
import { securityMonitor } from './security-monitor';

const FOCUSABLE_SELECTORS = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[role="button"]',
  '[role="menuitem"]'
].join(',');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const elements = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTORS));
  return(elements.filter((element) => {
    const isHidden = element.hasAttribute('aria-hidden') || element.getAttribute('tabindex') === '-1';
    const hasSize = element.offsetWidth > 0 || element.offsetHeight > 0;
    return(!isHidden && hasSize);
  }));
}

export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  context: string,
  { returnFocus = true }: { returnFocus?: boolean } = {}
): void {
  useEffect(() => {
    if (!active) {
      return;
    }

    const container = containerRef.current;
    if (!container) {
      return;
    }

    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let restoreTabIndex = false;

    if (!container.hasAttribute('tabindex')) {
      container.setAttribute('tabindex', '-1');
      container.dataset.securityFocusTrap = context;
      restoreTabIndex = true;
    }

    const focusFirst = () => {
      const focusable = getFocusableElements(container);
      const target = focusable[0] ?? container;
      requestAnimationFrame(() => {
        target.focus({ preventScroll: true });
      });
    };

    focusFirst();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') {
        return;
      }

      const focusable = getFocusableElements(container);

      if (focusable.length === 0) {
        event.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }

      const currentElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const currentIndex = currentElement ? focusable.indexOf(currentElement) : -1;
      let nextIndex = 0;

      if (event.shiftKey) {
        nextIndex = currentIndex <= 0 ? focusable.length - 1 : currentIndex - 1;
      } else {
        nextIndex = currentIndex === focusable.length - 1 ? 0 : currentIndex + 1;
      }

      event.preventDefault();
      focusable[nextIndex].focus({ preventScroll: true });
    };

    const enforceFocus = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || !container.contains(target)) {
        securityMonitor.logEvent('suspicious_activity', 'medium', 'Focus escaped secure region', {
          context
        });

        const focusable = getFocusableElements(container);
        const target = focusable[0] ?? container;
        event.stopPropagation();
        requestAnimationFrame(() => {
          target.focus({ preventScroll: true });
        });
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('focusin', enforceFocus, true);

    return(() => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('focusin', enforceFocus, true);

      if (restoreTabIndex) {
        container.removeAttribute('tabindex');
        delete container.dataset.securityFocusTrap;
      }

      if (returnFocus && previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus({ preventScroll: true });
      }
    });
  }, [containerRef, active, context, returnFocus]);
}
