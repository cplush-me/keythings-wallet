import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { Button } from '@keythings/extension-ui';

interface SlideUpPanelProps {
	isOpen: boolean;
	onClose: () => void;
	title?: string;
	children: React.ReactNode;
	className?: string;
	showCloseButton?: boolean;
}

export const SlideUpPanel: React.FC<SlideUpPanelProps> = ({
	isOpen,
	onClose,
	title,
	children,
	className = '',
	showCloseButton = true
}) => {
	const panelRef = useRef<HTMLDivElement>(null);
	const previousActiveElement = useRef<HTMLElement | null>(null);

	// Focus management
	useEffect(() => {
		if (isOpen) {
			previousActiveElement.current = document.activeElement as HTMLElement;
			// Small timeout to ensure DOM is rendered and transition started
			setTimeout(() => {
				panelRef.current?.focus();
			}, 50);
			document.body.style.overflow = 'hidden';
		} else {
			document.body.style.overflow = '';
			if (previousActiveElement.current) {
				previousActiveElement.current.focus();
			}
		}

		return () => {
			document.body.style.overflow = '';
		};
	}, [isOpen]);

	// Keyboard handling
	useEffect(() => {
		const handleKeyDown = (e: KeyboardEvent) => {
			if (!isOpen) return;

			if (e.key === 'Escape') {
				e.preventDefault();
				onClose();
			}
		};

		document.addEventListener('keydown', handleKeyDown);
		return () => document.removeEventListener('keydown', handleKeyDown);
	}, [isOpen, onClose]);

	if (!isOpen) return null;

	return (
		<div
			className="slide-up-panel-backdrop"
			onClick={onClose}
			role="presentation"
			style={{ animation: 'fadeIn 0.2s ease-out' }}
		>
			<div
				ref={panelRef}
				className={`slide-up-panel ${className}`}
				onClick={(e) => e.stopPropagation()}
				role="dialog"
				aria-modal="true"
				aria-labelledby={title ? "slide-up-panel-title" : undefined}
				tabIndex={-1}
				style={{ animation: 'slideUp 0.25s ease-out' }}
			>
				{(title || showCloseButton) && (
					<div className="slide-up-panel-header">
						{title && (
							<h3 id="slide-up-panel-title" className="slide-up-panel-title">
								{title}
							</h3>
						)}
						{showCloseButton && (
							<Button
								type="button"
								variant="ghost"
								size="icon"
								className="slide-up-panel-close"
								onClick={onClose}
								aria-label="Close panel"
							>
								<X size={20} />
							</Button>
						)}
					</div>
				)}
				<div className="slide-up-panel-content">
					{children}
				</div>
			</div>
		</div>
	);
};
