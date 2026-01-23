import React from 'react';
import { ChevronRight, Building2, Globe } from 'lucide-react';
import '../styles/pages/payout-methods.css';

export interface PayoutMethodData {
	id: string;
	type: 'internal-keeta' | 'anchor-network' | 'bank';
	label: string;
	group: 'network' | 'bank';
	subtitle?: string;
	iconUrl?: string;
	disabled?: boolean;
}

interface PayoutMethodStepProps {
	options: PayoutMethodData[];
	onSelect: (method: PayoutMethodData) => void;
}

export const PayoutMethodStep: React.FC<PayoutMethodStepProps> = ({
	options,
	onSelect
}) => {
	const networks = options.filter(o => o.group === 'network');
	const banks = options.filter(o => o.group === 'bank');

	const renderItem = (method: PayoutMethodData) => (
		<button
			key={method.id}
			type="button"
			className="send-payout-item"
			onClick={() => onSelect(method)}
			disabled={method.disabled}
		>
			<div className="send-payout-item-icon" aria-hidden="true">
				{method.iconUrl ? (
					<img src={method.iconUrl} alt="" />
				) : method.group === 'bank' ? (
					<Building2 size={18} />
				) : (
					<Globe size={18} />
				)}
			</div>

			<div className="send-payout-item-meta">
				<span className="send-payout-item-label">{method.label}</span>
				{method.subtitle ? (
					<span className="send-payout-item-subtitle">{method.subtitle}</span>
				) : null}
			</div>

			<div className="send-payout-item-arrow" aria-hidden="true">
				<ChevronRight size={18} />
			</div>
		</button>
	);

	return (
		<div className="send-payout-step-sections">
			{networks.length > 0 && (
				<div className="send-payout-section">
					<div className="send-payout-section-label">Network</div>
					<div className="send-payout-list-grouped">
						{networks.map(renderItem)}
					</div>
				</div>
			)}

			{banks.length > 0 && (
				<div className="send-payout-section">
					<div className="send-payout-section-label">Bank</div>
					<div className="send-payout-list-grouped">
						{banks.map(renderItem)}
					</div>
				</div>
			)}
		</div>
	);
};
