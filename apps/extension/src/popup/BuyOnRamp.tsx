import React from 'react';
import { CreditCard, ShieldCheck } from 'lucide-react';
import { Button } from '~/components/ui';

/**
 * BuyOnRamp content component - displays fiat on-ramp information.
 * Note: Header/navbar is provided by PopupShellAction at the Dashboard layer.
 */
export default function BuyOnRamp() {
	return(
		<div className="buy-onramp-content">
			<div className="unified-page-header">
				<h1>Buy crypto</h1>
				<p>Purchase KTA with your card or bank transfer</p>
			</div>

			<div className="wallet-settings-groups">
				<div className="wallet-settings-item">
					<header>
						<CreditCard size={16} />
						<h3>Fiat on-ramp</h3>
					</header>
					<div className="settings-toggle-text">
						<p>Buy KTA with your card or bank transfer. A full on-ramp flow is coming soon.</p>
					</div>
					<div className="settings-actions">
						<Button type="button" variant="surface" size="compact" disabled>
							<ShieldCheck size={16} />
							<span>On-ramp coming soon</span>
						</Button>
					</div>
					<p className="settings-toggle-text" style={{ marginTop: 8 }}>
						We are integrating a regulated provider to help you purchase crypto securely. Check back for live availability.
					</p>
				</div>
			</div>
		</div>
	);
}

