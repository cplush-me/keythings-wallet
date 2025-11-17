import React, { useEffect, useRef } from 'react';
import { enforceActionButtonSecurity } from '~/lib/ui-security';

export type ActionButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  description?: string;
  icon?: React.ReactNode;
  variant?: 'primary' | 'surface' | 'ghost' | 'danger';
  fullWidth?: boolean;
  align?: 'center' | 'start';
  size?: 'default' | 'compact';
};

const ActionButton: React.FC<ActionButtonProps> = ({
  label,
  description,
  icon,
  variant = 'surface',
  fullWidth = false,
  align = 'center',
  size = 'default',
  className,
  type = 'button',
  ...rest
}) => {
  const classes = [
    'action-btn',
    `action-btn--${variant}`,
    fullWidth ? 'action-btn--full' : null,
    align === 'start' ? 'action-btn--align-start' : null,
    size === 'compact' ? 'action-btn--compact' : null,
    description ? 'action-btn--with-description' : null,
    className,
  ]
    .filter(Boolean)
    .join(' ');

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
    <button
      ref={buttonRef}
      type={type}
      className={classes}
      data-security-role="action-button"
      {...rest}
    >
      {icon ? (
        <span className="action-btn__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span className="action-btn__content">
        <span className="action-btn__label">{label}</span>
        {description ? <span className="action-btn__description">{description}</span> : null}
      </span>
    </button>
  );
};

export default ActionButton;
