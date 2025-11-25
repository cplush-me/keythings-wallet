import React from 'react';
import { cn } from '~/lib/utils';

export type CardProps = React.HTMLAttributes<HTMLDivElement> & {
  padded?: boolean;
};

const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, padded = true, ...rest }, ref) => {
    const classes = cn(
      'rounded-md border border-glass-border bg-glass-surface shadow-sm backdrop-blur-md',
      padded ? 'p-md' : null,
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
