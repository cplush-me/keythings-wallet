import React from 'react';
import { cn } from '~/lib/utils';

export type CheckboxProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'checked' | 'onChange'> & {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
};

export const Checkbox: React.FC<CheckboxProps> = ({
  checked,
  onCheckedChange,
  label,
  description,
  error,
  className,
  disabled,
  id,
  name,
  value,
  'aria-describedby': ariaDescribedBy,
  ...rest
}) => {
  const generatedId = React.useId();
  const controlId = id ?? generatedId;
  const descriptionId = description ? `${controlId}-description` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [ariaDescribedBy, descriptionId, error ? errorId : null].filter(Boolean).join(' ') || undefined;
  const labelId = label ? `${controlId}-label` : undefined;

  return (
    <label
      className={cn('keeta-checkbox', disabled ? 'keeta-checkbox--disabled' : null, className)}
      htmlFor={controlId}
    >
      <input
        id={controlId}
        name={name}
        value={value}
        type="checkbox"
        className="keeta-checkbox__input"
        checked={checked}
        disabled={disabled}
        aria-describedby={describedBy}
        aria-labelledby={labelId}
        aria-invalid={!!error || undefined}
        onChange={(event) => onCheckedChange(event.target.checked)}
        {...rest}
      />
      <span
        className={cn('keeta-checkbox__box', checked ? 'keeta-checkbox__box--checked' : null)}
        aria-hidden="true"
      />
      <span className="keeta-checkbox__content">
        {label ? (
          <span id={labelId} className="keeta-checkbox__label">
            {label}
          </span>
        ) : null}
        {description ? (
          <span id={descriptionId} className="keeta-checkbox__description">
            {description}
          </span>
        ) : null}
        {error ? (
          <span id={errorId} className="keeta-checkbox__error" role="alert">
            {error}
          </span>
        ) : null}
      </span>
    </label>
  );
};
