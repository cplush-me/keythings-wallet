import * as React from 'react';
// Modal is an alias to Dialog for backwards compatibility
// Use Dialog components directly for new code

import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogFooter,
	DialogTitle,
	DialogDescription,
	DialogClose
} from "./dialog"

export interface ModalProps {
	open: boolean
	onClose?: () => void
	title?: string
	description?: string
	children: React.ReactNode
	className?: string
	dialogClassName?: string
	role?: "dialog" | "alertdialog"
}

const Modal = ({
	open,
	onClose,
	title,
	description,
	children,
	className,
	dialogClassName
}: ModalProps) => (
	<Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose?.()}>
		<DialogContent className={dialogClassName ?? className}>
			{(title || description) && (
				<DialogHeader>
					{title && <DialogTitle>{title}</DialogTitle>}
					{description && <DialogDescription>{description}</DialogDescription>}
				</DialogHeader>
			)}
			{children}
		</DialogContent>
	</Dialog>
)

Modal.displayName = "Modal"

export { Modal, DialogClose as ModalClose }
