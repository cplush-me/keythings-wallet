import React from 'react';
import { cn } from '~/lib/utils';

export type SkeletonProps = React.HTMLAttributes<HTMLDivElement> & {
  rounded?: boolean;
};

export const Skeleton = React.forwardRef<HTMLDivElement, SkeletonProps>(
  ({ className, style, rounded = true, ...rest }, ref) => {
    const classes = cn('keeta-skeleton', rounded ? 'keeta-skeleton--rounded' : null, className);

    return (
      <div
        ref={ref}
        className={classes}
        style={style}
        aria-hidden="true"
        {...rest}
      />
    );
  },
);

Skeleton.displayName = 'Skeleton';
