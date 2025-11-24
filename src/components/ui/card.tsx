import React from 'react';
import { cn } from '~/lib/utils';

export type CardProps = React.HTMLAttributes<HTMLDivElement> & {
  padded?: boolean;
};

const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, padded = true, ...rest }, ref) => {
    const classes = cn(
      'rounded-[var(--radius-md)] border border-[color:var(--glass-border)] bg-[color:var(--glass-surface)] shadow-[var(--shadow-sm)] backdrop-blur-md',
      padded ? 'p-[var(--spacing-md)]' : null,
      className,
    );

    return (
      <div
        ref={ref}
        className={classes}
        {...rest}
      />
    );
  },
);

Card.displayName = 'Card';

export { Card };
