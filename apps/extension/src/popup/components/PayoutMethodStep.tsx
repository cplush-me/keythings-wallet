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
			className="send-payout-item"
			onClick={() => onSelect(method)}
			disabled={method.disabled}
		>
			<span className="send-payout-item-icon" aria-hidden="true">
				{method.iconUrl ? (
					<img
						src={method.iconUrl}
						alt=""
						className="send-payout-item-icon-image"
					/>
				) : method.group === 'bank' ? (
					<Building2 size={16} />
				) : (
					<Globe size={16} />
				)}
			</span>

			<span className="send-payout-item-text">
				<span className="send-payout-item-title">{method.label}</span>
				{method.subtitle ? (
					<span className="send-payout-item-subtitle">{method.subtitle}</span>
				) : null}
			</span>

			<span className="send-payout-item-chevron" aria-hidden="true">
				<ChevronRight size={18} />
			</span>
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
