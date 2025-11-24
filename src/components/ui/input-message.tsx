import React from 'react';
import { cn } from '~/lib/utils';

export type InputMessageProps = React.HTMLAttributes<HTMLParagraphElement> & {
  tone?: 'info' | 'danger';
};

export const InputMessage = React.forwardRef<HTMLParagraphElement, InputMessageProps>(
  ({ className, tone = 'info', ...rest }, ref) => (
    <p
      ref={ref}
      className={cn('keeta-input-message', tone === 'danger' ? 'keeta-input-message--danger' : null, className)}
      {...rest}
    />
  ),
);

InputMessage.displayName = 'InputMessage';
