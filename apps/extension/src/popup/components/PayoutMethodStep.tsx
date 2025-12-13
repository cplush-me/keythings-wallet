import React from 'react';
import { ChevronRight, Building2, Globe } from 'lucide-react';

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
			className="token-card token-card--clickable send-payout-card"
			onClick={() => onSelect(method)}
			disabled={method.disabled}
		>
			<div className="token-card-icon" aria-hidden="true">
				{method.iconUrl ? (
					<img src={method.iconUrl} alt="" />
				) : method.group === 'bank' ? (
					<Building2 size={18} />
				) : (
					<Globe size={18} />
				)}
			</div>

			<div className="token-card-meta">
				<span className="token-card-name">{method.label}</span>
				{method.subtitle ? (
					<span className="token-card-symbol">{method.subtitle}</span>
				) : null}
			</div>

			<div className="token-card-amount" aria-hidden="true">
				<ChevronRight size={18} />
			</div>
		</button>
	);

	return (
		<div className="send-payout-step-sections">
			{networks.length > 0 && (
				<div className="send-payout-section">
					<div className="send-payout-section-label">Network</div>
					<div className="send-payout-list">
						{networks.map(renderItem)}
					</div>
				</div>
			)}

			{banks.length > 0 && (
				<div className="send-payout-section">
					<div className="send-payout-section-label">Bank</div>
					<div className="send-payout-list">
						{banks.map(renderItem)}
					</div>
				</div>
			)}
		</div>
	);
};
