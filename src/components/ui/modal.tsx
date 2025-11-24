import React from 'react';
import { cn } from '~/lib/utils';

export type ModalProps = {
  open: boolean;
  onClose?: () => void;
  title?: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  dialogClassName?: string;
  role?: 'dialog' | 'alertdialog';
};

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  description,
  children,
  className,
  dialogClassName,
  role = 'dialog',
}) => {
  const instanceId = React.useId();
  const titleId = title ? `${instanceId}-title` : undefined;
  const descriptionId = description ? `${instanceId}-description` : undefined;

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
    <div className={cn('keeta-modal__overlay', className)} role="presentation" onClick={onClose}>
      <div
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className={cn('keeta-modal', dialogClassName)}
        onClick={(event) => event.stopPropagation()}
      >
        {title ? (
          <div className="keeta-modal__header">
            <h2 id={titleId} className="keeta-modal__title">
              {title}
            </h2>
            {onClose ? (
              <button
                type="button"
                className="keeta-modal__close"
                onClick={onClose}
                aria-label="Close dialog"
              >
                ×
              </button>
            ) : null}
          </div>
        ) : onClose ? (
          <div className="keeta-modal__header keeta-modal__header--bare">
            <button
              type="button"
              className="keeta-modal__close"
              onClick={onClose}
              aria-label="Close dialog"
            >
              ×
            </button>
          </div>
        ) : null}
        {description ? (
          <p id={descriptionId} className="keeta-modal__description">
            {description}
          </p>
        ) : null}
        <div className="keeta-modal__body">{children}</div>
      </div>
    </div>
  );
};
