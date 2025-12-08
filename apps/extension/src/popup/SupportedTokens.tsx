import React from 'react';
import { PopupPageHeader } from './components/PopupPageHeader';
import './pages/receive.css';

const KEETA_NETWORK_ICON_URL = new URL('../../../../icons/keeta-logo.jpg', import.meta.url).href;

type SupportedTokensProps = {
	onBack: () => void;
};

const SupportedTokens: React.FC<SupportedTokensProps> = ({ onBack }) => {
	return(
		<div className="supported-tokens-page">
			<PopupPageHeader
				title="Supported Tokens"
				subtitle="Tokens compatible with your Keeta Network address"
			/>
			<div className="receive-supported-tokens">
				<div className="receive-token-item">
					<div className="receive-token-icon">
						<img src={KEETA_NETWORK_ICON_URL} alt="Keeta" />
					</div>
					<div className="receive-token-info">
						<span className="receive-token-name">Keeta</span>
						<span className="receive-token-ticker">KTA</span>
					</div>
				</div>
			</div>
		</div>
	);
};

export default SupportedTokens;
