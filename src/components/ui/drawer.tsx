import React from 'react';
import { cn } from '~/lib/utils';

export type DrawerSide = 'left' | 'right' | 'bottom';

export type DrawerProps = {
  open: boolean;
  onClose?: () => void;
  side?: DrawerSide;
  title?: string;
  children: React.ReactNode;
  className?: string;
  panelClassName?: string;
};

export const Drawer: React.FC<DrawerProps> = ({
  open,
  onClose,
  side = 'right',
  title,
  children,
  className,
  panelClassName,
}) => {
  const instanceId = React.useId();
  const titleId = title ? `${instanceId}-title` : undefined;

  React.useEffect(() => {
    if (!open || !onClose) {
      return undefined;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div className={cn('keeta-drawer__overlay', className)} role="presentation" onClick={onClose}>
      <aside
        className={cn('keeta-drawer', `keeta-drawer--${side}`, panelClassName)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="keeta-drawer__header">
          {title ? (
            <h2 id={titleId} className="keeta-drawer__title">
              {title}
            </h2>
          ) : null}
          {onClose ? (
            <button
              type="button"
              className="keeta-drawer__close"
              onClick={onClose}
              aria-label="Close drawer"
            >
              ×
            </button>
          ) : null}
        </div>
        <div className="keeta-drawer__body">{children}</div>
      </aside>
    </div>
  );
};
