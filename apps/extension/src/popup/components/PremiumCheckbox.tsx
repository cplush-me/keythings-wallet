import React from 'react';
import { Check } from 'lucide-react';
import './PremiumCheckbox.css';

type PremiumCheckboxProps = {
	checked: boolean;
	onCheckedChange: (checked: boolean) => void;
	label: string;
	description?: string;
	disabled?: boolean;
};

export const PremiumCheckbox: React.FC<PremiumCheckboxProps> = ({
	checked,
	onCheckedChange,
	label,
	description,
	disabled = false
}) => {
	return (
		<div
			className={`premium-checkbox-container ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}`}
			onClick={() => !disabled && onCheckedChange(!checked)}
			role="checkbox"
			aria-checked={checked}
			aria-disabled={disabled}
			tabIndex={disabled ? -1 : 0}
			onKeyDown={(e) => {
				if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
					e.preventDefault();
					onCheckedChange(!checked);
				}
			}}
		>
			<div className="premium-checkbox-control">
				<Check size={14} className="premium-checkbox-icon" strokeWidth={3} />
			</div>
			<div className="premium-checkbox-content">
				<div className="premium-checkbox-label">{label}</div>
				{description && <div className="premium-checkbox-description">{description}</div>}
			</div>
		</div>
	);
};
