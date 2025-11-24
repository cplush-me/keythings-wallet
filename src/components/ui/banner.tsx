import React from 'react';
import { cn } from '~/lib/utils';

export type BannerVariant = 'info' | 'success' | 'warning' | 'danger';

export type BannerProps = React.HTMLAttributes<HTMLDivElement> & {
  variant?: BannerVariant;
  title?: string;
  description?: string;
  onClose?: () => void;
};

export const Banner = React.forwardRef<HTMLDivElement, BannerProps>(
  ({ className, variant = 'info', title, description, children, onClose, role, ...rest }, ref) => {
    const classes = cn('keeta-banner', `keeta-banner--${variant}`, className);
    const bannerRole = role ?? (variant === 'danger' || variant === 'warning' ? 'alert' : 'status');

    return (
      <div
        ref={ref}
        className={classes}
        role={bannerRole}
        {...rest}
      >
        <div className="keeta-banner__content">
          {title ? <div className="keeta-banner__title">{title}</div> : null}
          {description ? <div className="keeta-banner__description">{description}</div> : null}
          {children}
        </div>
        {onClose ? (
          <button type="button" className="keeta-banner__close" onClick={onClose} aria-label="Dismiss">
            ×
          </button>
        ) : null}
      </div>
    );
  },
);

Banner.displayName = 'Banner';
