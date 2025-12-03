import React from 'react';
import { cn } from '~/lib/utils';

export type ToggleProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'checked' | 'onChange'> & {
	checked: boolean;
	onCheckedChange: (checked: boolean) => void;
	'aria-label'?: string;
	className?: string;
};

export const Toggle = React.forwardRef<HTMLLabelElement, ToggleProps>(({ 
	checked,
	onCheckedChange,
	'aria-label': ariaLabel,
	className,
	disabled,
	id,
	name,
	value,
	'aria-labelledby': ariaLabelledby,
	'aria-describedby': ariaDescribedBy,
	...rest
}, ref) => {
	const switchClasses = cn(
		'settings-toggle-switch',
		checked ? 'settings-toggle-switch--on' : null,
		disabled ? 'settings-toggle-switch--disabled' : null
	);

	return(
		<label ref={ref} className={cn('settings-toggle-label', className)} htmlFor={id}>
			<input
				id={id}
				name={name}
				value={value}
				type="checkbox"
				role="switch"
				className="visually-hidden"
				aria-label={ariaLabel}
				aria-labelledby={ariaLabelledby}
				aria-describedby={ariaDescribedBy}
				aria-checked={checked}
				aria-disabled={disabled || undefined}
				checked={checked}
				disabled={disabled}
				onChange={(event) => onCheckedChange(event.target.checked)}
				{...rest}
			/>
			<span
				className={switchClasses}
				aria-hidden="true"
			>
				<span className="settings-toggle-thumb" />
			</span>
		</label>
	);
});

Toggle.displayName = 'Toggle';

