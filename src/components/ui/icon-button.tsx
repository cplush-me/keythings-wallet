import React from 'react';
import { cn } from '~/lib/utils';

export type IconButtonVariant = 'surface' | 'ghost' | 'primary' | 'danger';
export type IconButtonSize = 'sm' | 'md';

export type IconButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: IconButtonVariant;
  size?: IconButtonSize;
};

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    {
      className,
      variant = 'surface',
      size = 'md',
      type = 'button',
      children,
      ...rest
    },
    ref,
  ) => {
    const classes = cn(
      'keeta-icon-button',
      `keeta-icon-button--${variant}`,
      `keeta-icon-button--${size}`,
      className,
    );

    return (
      <button
        ref={ref}
        type={type}
        className={classes}
        {...rest}
      >
        {children}
      </button>
    );
  },
);

IconButton.displayName = 'IconButton';
