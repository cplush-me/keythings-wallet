import * as React from 'react';

import { cn } from '~/lib/utils';

interface AvatarRingProps {
  children: React.ReactNode;
  className?: string;
}

export const AvatarRing: React.FC<AvatarRingProps> = ({ children, className }) => {
  return (
    <div
      className={cn(
        'relative inline-flex items-center justify-center rounded-full p-[2px]',
        'bg-[conic-gradient(from_180deg,var(--accent),rgba(255,255,255,0.08),var(--accent-muted),rgba(255,255,255,0.08),var(--accent))]',
        'shadow-[0_0_30px_rgba(0,0,0,0.55)]',
      )}
    >
      <div
        className={cn(
          'rounded-full bg-[color:var(--bg)] overflow-hidden',
          'flex items-center justify-center',
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
};
