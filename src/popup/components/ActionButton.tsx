import React, { useEffect, useRef } from 'react';
import { enforceActionButtonSecurity } from '~/lib/ui-security';
import { cn } from '~/lib/utils';
import { Button } from '~/components/ui';

export type ActionButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  description?: string;
  icon?: React.ReactNode;
  variant?: 'primary' | 'surface' | 'ghost' | 'danger';
  fullWidth?: boolean;
  align?: 'center' | 'start';
  size?: 'default' | 'compact';
  layout?: 'row' | 'stacked';
};

const ActionButton: React.FC<ActionButtonProps> = ({
  label,
  description,
  icon,
  variant = 'surface',
  fullWidth = false,
  align = 'center',
  size = 'default',
  layout = 'row',
  className,
  type = 'button',
  ...rest
}) => {
  const classes = cn(
    'action-btn',
    `action-btn--${variant}`,
    fullWidth && 'action-btn--full',
    align === 'start' && 'action-btn--align-start',
    size === 'compact' && 'action-btn--compact',
    description && 'action-btn--with-description',
    layout === 'stacked' && 'action-btn--stacked',
    className,
  );

  const buttonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const button = buttonRef.current;
    if (!button) {
      return undefined;
    }

    return enforceActionButtonSecurity(button, {
      label,
      description: description ?? '',
      type,
    });
  }, [description, label, type]);

  return (
    <Button
      ref={buttonRef}
      type={type}
      variant={variant}
      size={size === 'compact' ? 'compact' : 'default'}
      fullWidth={fullWidth}
      className={classes}
      data-security-role="action-button"
      {...rest}
    >
      <span className="action-btn__stack">
        <span className="action-btn__row">
          {icon ? (
            <span className="action-btn__icon" aria-hidden="true">
              {icon}
            </span>
          ) : null}
          <span className="action-btn__label">{label}</span>
        </span>
        {description ? <span className="action-btn__description">{description}</span> : null}
      </span>
    </Button>
  );
};

export default ActionButton;
