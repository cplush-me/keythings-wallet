import React from 'react';
import { cn } from '~/lib/utils';

export type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement> & {
  invalid?: boolean;
  descriptionId?: string;
  errorId?: string;
};

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      className,
      invalid = false,
      descriptionId,
      errorId,
      'aria-describedby': ariaDescribedBy,
      children,
      ...rest
    },
    ref,
  ) => {
    const classes = cn('keeta-input keeta-select', invalid ? 'border-[color:var(--danger)]' : null, className);
    const describedBy = [ariaDescribedBy, descriptionId, invalid ? errorId : null]
      .filter(Boolean)
      .join(' ') || undefined;

    return (
      <select
        ref={ref}
        className={classes}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        {...rest}
      >
        {children}
      </select>
    );
  },
);

Select.displayName = 'Select';
