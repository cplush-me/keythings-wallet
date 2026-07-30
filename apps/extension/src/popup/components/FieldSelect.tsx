import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export type FieldSelectOption = {
	readonly value: string;
	readonly label: string;
	/** Leading visual, e.g. a flag. Shown in the panel and on the trigger. */
	readonly icon?: React.ReactNode;
};

type FieldSelectProps = {
	readonly value: string;
	readonly options: ReadonlyArray<FieldSelectOption>;
	readonly onChange: (value: string) => void;
	/** Accessible name for the control; there is no visible <label> wired to it. */
	readonly label: string;
	readonly placeholder?: string;
	readonly disabled?: boolean;
	/**
	 * `grouped` drops the trigger's own border and padding for use inside a
	 * .send-form-grouped-card, where the card supplies the frame — the same
	 * treatment .send-form-grouped-input gives text inputs there.
	 */
	readonly variant?: 'default' | 'grouped';
};

/**
 * Full-width dropdown for stacked form fields, built on the shared
 * `.dropdown-*` classes in styles/components/dropdowns.css.
 *
 * Deliberately NOT the Radix `Select` from @keythings/extension-ui. That
 * component renders a <style> element through dangerouslySetInnerHTML and
 * pulls in react-remove-scroll, which appends a second <style> imperatively.
 * Extension pages run under `style-src 'self'` (see manifest-data.ts), so
 * Chrome blocks both and logs a CSP violation. The same applies to Radix
 * dialog, sheet, command, popover, dropdown-menu and scroll-area.
 *
 * Everything here is class-based CSS. React's `style` prop would actually be
 * fine — it writes through CSSOM, which `style-src` does not police — but a
 * <style> element or a `style="..."` attribute is not.
 */
export const FieldSelect: React.FC<FieldSelectProps> = ({
	value,
	options,
	onChange,
	label,
	placeholder = 'Select an option',
	disabled = false,
	variant = 'default'
}) => {
	const [open, setOpen] = useState(false);
	const anchorRef = useRef<HTMLDivElement | null>(null);
	const triggerRef = useRef<HTMLButtonElement | null>(null);
	const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
	const listboxId = useId();

	const selectedIndex = options.findIndex((option) => option.value === value);
	const selectedOption = selectedIndex === -1 ? undefined : options[selectedIndex];
	const selectedLabel = selectedOption?.label;

	const close = useCallback((returnFocus: boolean): void => {
		setOpen(false);
		if (returnFocus) {
			triggerRef.current?.focus();
		}
	}, []);

	// Dismiss on a press anywhere outside the control. pointerdown rather than
	// click so the panel closes before the press lands on whatever is beneath.
	useEffect(() => {
		if (!open) {
			return;
		}
		const handlePointerDown = (event: PointerEvent): void => {
			const target = event.target instanceof Node ? event.target : null;
			if (target !== null && anchorRef.current?.contains(target) === true) {
				return;
			}
			setOpen(false);
		};
		document.addEventListener('pointerdown', handlePointerDown);
		return () => {
			document.removeEventListener('pointerdown', handlePointerDown);
		};
	}, [open]);

	// Move focus into the list on open so arrows, Enter and Escape all work
	// without a pointer.
	useEffect(() => {
		if (!open) {
			return;
		}
		const target = selectedIndex === -1 ? 0 : selectedIndex;
		optionRefs.current[target]?.focus();
	}, [open, selectedIndex]);

	const focusOption = (index: number): void => {
		if (options.length === 0) {
			return;
		}
		const wrapped = ((index % options.length) + options.length) % options.length;
		optionRefs.current[wrapped]?.focus();
	};

	const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			setOpen(true);
		}
	};

	const handleListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
		const current = optionRefs.current.findIndex(
			(node) => node !== null && node === document.activeElement
		);
		switch (event.key) {
			case 'ArrowDown':
				event.preventDefault();
				focusOption(current + 1);
				break;
			case 'ArrowUp':
				event.preventDefault();
				focusOption(current - 1);
				break;
			case 'Home':
				event.preventDefault();
				focusOption(0);
				break;
			case 'End':
				event.preventDefault();
				focusOption(options.length - 1);
				break;
			case 'Escape':
				event.preventDefault();
				close(true);
				break;
			case 'Tab':
				// Let focus leave naturally, but do not leave an orphaned panel open.
				close(false);
				break;
			default:
				break;
		}
	};

	return (
		<div className="dropdown" ref={anchorRef}>
			<button
				type="button"
				ref={triggerRef}
				className={`dropdown-trigger ${variant === 'grouped' ? 'dropdown-trigger--grouped' : ''}`}
				onClick={() => {
					setOpen((previous) => !previous);
				}}
				onKeyDown={handleTriggerKeyDown}
				disabled={disabled}
				aria-haspopup="listbox"
				aria-expanded={open}
				aria-controls={open ? listboxId : undefined}
				aria-label={label}
			>
				<div className="dropdown-content">
					{selectedOption?.icon !== undefined ? (
						<span className="dropdown-option-icon" aria-hidden="true">
							{selectedOption.icon}
						</span>
					) : null}
					<span className={`dropdown-value ${selectedLabel === undefined ? 'text-muted' : ''}`}>
						{selectedLabel ?? placeholder}
					</span>
					<ChevronDown
						size={16}
						className={`dropdown-chevron ${open ? 'dropdown-chevron--open' : ''}`}
						aria-hidden="true"
					/>
				</div>
			</button>
			{open ? (
				<div
					className="dropdown-menu dropdown-menu--block"
					id={listboxId}
					role="listbox"
					aria-label={label}
					onKeyDown={handleListKeyDown}
				>
					{options.map((option, index) => (
						<button
							key={option.value}
							type="button"
							ref={(node) => {
								optionRefs.current[index] = node;
							}}
							className={`dropdown-option ${option.value === value ? 'dropdown-option--selected' : ''}`}
							role="option"
							aria-selected={option.value === value}
							onClick={() => {
								onChange(option.value);
								close(true);
							}}
						>
							{option.icon !== undefined ? (
								<span className="dropdown-option-icon" aria-hidden="true">
									{option.icon}
								</span>
							) : null}
							<div className="dropdown-option-text">
								<span className="dropdown-option-name">{option.label}</span>
							</div>
							{option.value === value ? (
								<Check size={14} className="dropdown-option-check" aria-hidden="true" />
							) : null}
						</button>
					))}
				</div>
			) : null}
		</div>
	);
};
