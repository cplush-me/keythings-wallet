import React from 'react';
import { cn } from '~/lib/utils';

export type BackButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: React.ReactNode;
};

const BackButton = React.forwardRef<HTMLButtonElement, BackButtonProps>(
  ({ className, icon, children, type = 'button', ...rest }, ref) => {
    const classes = cn('back-chip', className);

    return (
      <button
        ref={ref}
        type={type}
        className={classes}
        {...rest}
      >
        {icon}
        {children ? <span>{children}</span> : null}
      </button>
    );
  },
);

BackButton.displayName = 'BackButton';

export { BackButton };
