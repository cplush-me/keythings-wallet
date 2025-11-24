import React from 'react';
import { cn } from '~/lib/utils';

export type BadgeVariant = 'neutral' | 'success' | 'warning' | 'danger';

export type BadgeProps = React.HTMLAttributes<HTMLSpanElement> & {
  variant?: BadgeVariant;
};

export const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className, variant = 'neutral', ...rest }, ref) => {
    const classes = cn('keeta-badge', `keeta-badge--${variant}`, className);

    return (
      <span
        ref={ref}
        className={classes}
        {...rest}
      />
    );
  },
);

Badge.displayName = 'Badge';
