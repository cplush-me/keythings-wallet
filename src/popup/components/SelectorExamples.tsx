import React from 'react';
import { FromSelector } from './FromSelector';
import { PayoutMethodSelector } from './PayoutMethodSelector';

/**
 * Example component showing how to use FromSelector and PayoutMethodSelector
 * Note: Labels should be managed externally for consistent spacing
 */
export const SelectorExamples: React.FC = () => {
    const examplePayoutMethod = {
        id: 'keeta-internal',
        label: 'Keeta Network',
        subtitle: 'Testnet',
        iconUrl: '/icons/TLEOfKos_400x400.jpg'
    };

    const handlePayoutMethodClick = () => {
        console.log('Payout method clicked');
    };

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
                    payoutMethod={examplePayoutMethod}
                    onClick={handlePayoutMethodClick}
                />
            </section>

            <section>
                <h2>PayoutMethodSelector - Compact Variant</h2>
                <PayoutMethodSelector
                    payoutMethod={examplePayoutMethod}
                    onClick={handlePayoutMethodClick}
                    compact={true}
                />
            </section>

            <section>
                <h2>PayoutMethodSelector - Compact Variant (No Subtitle)</h2>
                <PayoutMethodSelector
                    payoutMethod={{
                        id: 'base-anchor',
                        label: 'Base Network'
                    }}
                    onClick={handlePayoutMethodClick}
                    compact={true}
                />
            </section>
        </div>
    );
};
