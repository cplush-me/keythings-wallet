import React from 'react';
import { cn } from '~/lib/utils';

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  invalid?: boolean;
  descriptionId?: string;
  errorId?: string;
};

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    {
      className,
      invalid = false,
      descriptionId,
      errorId,
      'aria-describedby': ariaDescribedBy,
      rows = 3,
      ...rest
    },
    ref,
  ) => {
    const classes = cn('keeta-input keeta-textarea', invalid ? 'border-[color:var(--danger)]' : null, className);
    const describedBy = [ariaDescribedBy, descriptionId, invalid ? errorId : null]
      .filter(Boolean)
      .join(' ') || undefined;

    return (
      <textarea
        ref={ref}
        className={classes}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        rows={rows}
        {...rest}
      />
    );
  },
);

Textarea.displayName = 'Textarea';
