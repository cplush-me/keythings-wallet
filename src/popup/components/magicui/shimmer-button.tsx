import React from 'react';

import ActionButton, { type ActionButtonProps } from '../ActionButton';
import { cn } from '~/lib/utils';

export type ShimmerActionButtonProps = ActionButtonProps;

export const ShimmerActionButton: React.FC<ShimmerActionButtonProps> = ({ className, ...props }) => {
  return (
    <div className="shimmer-button">
      <ActionButton
        {...props}
        className={cn('shimmer-button-inner', className)}
      />
    </div>
  );
};
