import React, { useState } from 'react';
import { FromSelector } from './FromSelector';
import { PayoutMethodSelector } from './PayoutMethodSelector';

/**
 * Example component showing how to use FromSelector and PayoutMethodSelector
 * Note: Labels should be managed externally for consistent spacing
 */
export const SelectorExamples: React.FC = () => {
	const options = [
		{
			id: 'keeta-internal',
			label: 'Keeta Network',
			subtitle: 'Testnet',
			iconUrl: '/icons/keeta-logo.jpg'
		},
		{
			id: 'base-anchor',
			label: 'Base Network'
		}
	];

	const [value, setValue] = useState(options[0]?.id ?? '');

	return (
		<div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
			<section>
				<h2>FromSelector Component</h2>
				<h3 className="send-section-title">From</h3>
				<FromSelector
					walletName="My Keeta Wallet"
					address="keeta...abc123"
				/>
			</section>

			<section>
				<h2>PayoutMethodSelector - Normal Variant</h2>
				<h3 className="send-section-title">Payout Method</h3>
				<PayoutMethodSelector
					value={value}
					onValueChange={setValue}
					options={options}
				/>
			</section>

			<section>
				<h2>PayoutMethodSelector - Compact Variant</h2>
				<PayoutMethodSelector
					value={value}
					onValueChange={setValue}
					options={options}
					compact
				/>
			</section>

			<section>
				<h2>PayoutMethodSelector - Compact Variant (No Subtitle)</h2>
				<PayoutMethodSelector
					value={value}
					onValueChange={setValue}
					options={options.map((option) => ({ ...option, subtitle: undefined }))}
					compact
				/>
			</section>
		</div>
	);
};
