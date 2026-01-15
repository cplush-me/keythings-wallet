import React, { type ReactNode } from 'react';
import { cn } from '~/shared/lib/cn';

interface SlideUpPanelProps {
	isOpen: boolean;
	onClose: () => void;
	children: ReactNode;
	className?: string;
	title?: string;
}

export function SlideUpPanel({ isOpen, onClose, children, className, title }: SlideUpPanelProps) {
	if (!isOpen) return null;

	return (
		<div className={cn('slide-up-panel-overlay', className)} onClick={onClose}>
			<div className="slide-up-panel" onClick={(e) => e.stopPropagation()}>
				{title && <h3 className="panel-title">{title}</h3>}
				{children}
			</div>
		</div>
	);
}
