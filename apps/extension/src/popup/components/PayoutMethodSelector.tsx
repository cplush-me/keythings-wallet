import React from 'react';
import { Wallet } from 'lucide-react';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue
} from '@keythings/extension-ui';
import { cn } from '~/lib/utils';

export interface PayoutMethodData {
	id: string;
	label: string;
	subtitle?: string;
	iconUrl?: string;
	disabled?: boolean;
}

export interface PayoutMethodSelectorProps {
	value: string;
	onValueChange: (value: string) => void;
	options: PayoutMethodData[];
	className?: string;
	compact?: boolean;
}

/**
 * PayoutMethodSelector - Dropdown for selecting payout methods using shadcn Select
 */
export const PayoutMethodSelector: React.FC<PayoutMethodSelectorProps> = ({
	value,
	onValueChange,
	options = [],
	className = '',
	compact = false
}) => {
	// Find selected option to handle visual rendering
	const selected = React.useMemo(() => options?.find(o => o.id === value), [options, value]);


	// TEMPORARY: Reverting to simple button to debug React Error #185 (Max update depth)
	// Suspecting Radix Select Portal issue in this environment
	return (
		<button
			type="button"
			className={cn(
				"w-full h-auto py-2 px-3 flex items-center gap-3 bg-surface border border-border rounded-md text-left",
				compact && "py-1.5 px-2",
				className
			)}
			onClick={() => {
				// Temporary: allow cycling through options for basic testing if needed
				// const idx = options.findIndex(o => o.id === value);
				// const next = options[(idx + 1) % options.length];
				// onValueChange(next.id);
			}}
		>
			{selected ? (
				<div className="flex items-center gap-3">
					<div
						className="flex-shrink-0 flex items-center justify-center w-8 h-8 rounded-full bg-background border border-border/50 overflow-hidden"
						style={{ width: '2rem', height: '2rem' }}
					>
						{selected.iconUrl ? (
							<img
								src={selected.iconUrl}
								alt=""
								className="w-full h-full object-cover"
							/>
						) : (
							<Wallet size={16} className="text-muted-foreground" />
						)}
					</div>
					<div className="flex flex-col">
						<span className="text-sm font-medium leading-none">{selected.label}</span>
						{selected.subtitle && !compact && (
							<span className="text-xs text-muted-foreground mt-0.5">{selected.subtitle}</span>
						)}
					</div>
				</div>
			) : (
				<span className="text-sm text-muted">Select Payout Method</span>
			)}
		</button>
	);
};
