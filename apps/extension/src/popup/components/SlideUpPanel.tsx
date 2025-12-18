import React from 'react';
import { X } from 'lucide-react';
import { Button } from '@keythings/extension-ui';

interface SlideUpPanelProps {
	isOpen: boolean;
	onClose: () => void;
	title?: string;
	children: React.ReactNode;
	className?: string;
	showCloseButton?: boolean;
	closeIcon?: React.ReactNode;
}

export const SlideUpPanel: React.FC<SlideUpPanelProps> = ({
	isOpen,
	onClose,
	title,
	children,
	className = '',
	showCloseButton = true,
	closeIcon
}) => {
	React.useEffect(() => {
		if (!isOpen) {
			return;
		}

		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				onClose();
			}
		};

		document.addEventListener('keydown', handleKeyDown);
		return () => document.removeEventListener('keydown', handleKeyDown);
	}, [isOpen, onClose]);

	if (!isOpen) {
		return null;
	}

	return (
		<div className="slide-up-panel-backdrop" role="presentation" onClick={onClose}>
			<div
				className={`slide-up-panel ${className}`}
				role="dialog"
				aria-modal="true"
				aria-label={title || 'Dialog'}
				onClick={(e) => e.stopPropagation()}
			>
				{(title || showCloseButton) && (
					<div className="slide-up-panel-header">
						{title && (
							<h3 className="slide-up-panel-title" aria-hidden="true">
								{title}
							</h3>
						)}
						{showCloseButton && (
							<Button
								type="button"
								variant="ghost"
								size="icon"
								className="slide-up-panel-close"
								aria-label="Close panel"
								onClick={onClose}
							>
								{closeIcon || <X size={20} />}
							</Button>
						)}
					</div>
				)}
				<div className="slide-up-panel-content">{children}</div>
			</div>
		</div>
	);
};
