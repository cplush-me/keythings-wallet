import React from 'react';
import { cn } from '~/lib/utils';

export type ButtonVariant = 'primary' | 'surface' | 'ghost' | 'danger';

export type ButtonSize = 'default' | 'compact';

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  leadingIcon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
  loading?: boolean;
  loadingLabel?: string;
};

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'surface',
      size = 'default',
      fullWidth = false,
      type = 'button',
      leadingIcon,
      trailingIcon,
      loading = false,
      loadingLabel: _loadingLabel = 'Loading',
      children,
      disabled,
      ...rest
    },
    ref,
  ) => {
    const classes = cn(
      'keeta-button',
      `keeta-button--${variant}`,
      size === 'compact' ? 'keeta-button--compact' : null,
      fullWidth ? 'w-full max-w-none' : null,
      loading ? 'keeta-button--loading' : null,
      className,
    );

    const isDisabled = disabled || loading;

    return (
      <button
        ref={ref}
        type={type}
        className={classes}
        aria-busy={loading || undefined}
        disabled={isDisabled}
        {...rest}
      >
        {loading ? (
          <span className="keeta-spinner keeta-spinner--sm keeta-button__spinner" aria-hidden="true">
            <span className="keeta-spinner__circle" aria-hidden="true" />
          </span>
        ) : (
          leadingIcon
        )}
        <span className="keeta-button__label">{children}</span>
        {!loading ? trailingIcon : null}
      </button>
    );
  },
);

Button.displayName = 'Button';

export { Button };
