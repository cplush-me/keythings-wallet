import React from 'react';
import { cn } from '~/lib/utils';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement> & {
  invalid?: boolean;
  descriptionId?: string;
  errorId?: string;
};

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      type = 'text',
      invalid = false,
      descriptionId,
      errorId,
      'aria-describedby': ariaDescribedBy,
      ...rest
    },
    ref,
  ) => {
    const classes = cn('keeta-input', invalid ? 'border-[color:var(--danger)]' : null, className);
    const describedBy = [ariaDescribedBy, descriptionId, invalid ? errorId : null]
      .filter(Boolean)
      .join(' ') || undefined;

    return (
      <input
        ref={ref}
        type={type}
        className={classes}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        {...rest}
      />
    );
  },
);

Input.displayName = 'Input';

export { Input };
