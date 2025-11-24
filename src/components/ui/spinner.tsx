import React from 'react';
import { cn } from '~/lib/utils';

export type SpinnerProps = React.HTMLAttributes<HTMLSpanElement> & {
  size?: 'sm' | 'md';
  'aria-label'?: string;
};

export const Spinner = React.forwardRef<HTMLSpanElement, SpinnerProps>(
  ({ className, size = 'md', 'aria-label': ariaLabel = 'Loading', ...rest }, ref) => (
    <span
      ref={ref}
      role="status"
      aria-label={ariaLabel}
      className={cn('keeta-spinner', `keeta-spinner--${size}`, className)}
      {...rest}
    >
      <span className="keeta-spinner__circle" aria-hidden="true" />
    </span>
  ),
);

Spinner.displayName = 'Spinner';
