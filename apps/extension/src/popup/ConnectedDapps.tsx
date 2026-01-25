import React, { useState } from 'react';
import { Globe2, Loader2, PlugZap } from 'lucide-react';
import { Button } from '@keythings/extension-ui';
import { PopupPageHeader } from './components/PopupPageHeader';
import type { ConnectedDappInfo } from '~/types/connected-dapp';

const extractHost = (origin: string): string => {
	try {
		return new URL(origin).host;
	} catch {
		return origin;
	}
};

const getFaviconUrl = (origin: string): string | null => {
	try {
		// Use the native Chrome extension favicon API
		// This requires 'favicon' permission in manifest
		const url = new URL(chrome.runtime.getURL('/_favicon/'));
		url.searchParams.set('pageUrl', origin);
		url.searchParams.set('size', '64');
		const faviconUrl = url.toString();

		globalThis.console.log('[ConnectedDapps] Generated native favicon URL:', { origin, faviconUrl });
		return faviconUrl;
	} catch (e) {
		globalThis.console.error('[ConnectedDapps] Failed to generate native favicon URL:', { origin, error: e });
		return null;
	}
};

const DappIcon: React.FC<{ origin: string }> = ({ origin }) => {
	const [error, setError] = useState(false);
	const faviconUrl = getFaviconUrl(origin);

	// globalThis.console.log('[ConnectedDapps] Rendering DappIcon:', { origin, faviconUrl, error });

	if (error || !faviconUrl) {
		return (
			<div className="contacts-row-avatar connected-dapps-avatar" aria-hidden="true">
				<Globe2 size={18} />
			</div>
		);
	}

	return (
		<div className="contacts-row-avatar connected-dapps-avatar" aria-hidden="true">
			<img
				src={faviconUrl}
				alt=""
				className="w-full h-full object-contain rounded-full"
				onError={(e) => {
					globalThis.console.error('[ConnectedDapps] Image load error:', { origin, faviconUrl, event: e });
					setError(true);
				}}
				onLoad={() => {
					globalThis.console.log('[ConnectedDapps] Image loaded successfully:', { origin, faviconUrl });
				}}
			/>
		</div>
	);
};

const formatTimestamp = (value: number | null): string => {
	if (typeof value !== 'number' || Number.isNaN(value) || value <= 0) {
		return 'Unknown';
	}
	try {
		return new Date(value).toLocaleString();
	} catch {
		return 'Unknown';
	}
};

interface ConnectedDappsProps {
	dapps: ConnectedDappInfo[];
	loading: boolean;
	error: string | null;
	onDisconnect: (origin: string) => Promise<void>;
	disconnectingOrigin: string | null;
}

/**
 * ConnectedDapps content component - displays connected dApps list.
 * Note: Header/navbar is provided by PopupShellAction at the Dashboard layer.
 */
const ConnectedDapps: React.FC<ConnectedDappsProps> = ({
	dapps,
	loading,
	error,
	onDisconnect,
	disconnectingOrigin
}) => {
	return (
		<>
			<PopupPageHeader
				title="Connections"
				subtitle="Review the websites that you connected your wallet."
			/>

			<div className="connected-dapps-list">
				{error ? (
					<div className="connected-dapps-error" role="alert">
						{error}
					</div>
				) : null}
				<div className="unified-section-header">
					<h3>Connected Websites</h3>
				</div>
				<div className="virtualized-contacts-list">
					<div className="contacts-list" aria-live="polite">
						{loading ? (
							<div className="contacts-empty">
								<Loader2 size={18} className="animate-spin" />
								<span>Loading connected dapps...</span>
							</div>
						) : dapps.length === 0 ? (
							<div className="contacts-empty">
								<Globe2 size={18} />
								<p>No dapps are currently connected.</p>
							</div>
						) : (
							dapps.map((entry) => {
								const host = extractHost(entry.origin);
								const approvedLabel = formatTimestamp(entry.approvedAt);
								const lastUsedLabel = formatTimestamp(entry.lastUsed);

								return (
									<div key={entry.origin} className="contacts-row connected-dapps-row">
										<DappIcon origin={entry.origin} />
										<div className="contacts-row-info connected-dapps-info">
											<div className="contacts-row-name" title={entry.origin}>
												{host}
											</div>
											<div className="connected-dapps-meta">
												<span className="connected-dapps-meta-item">Connected: {approvedLabel}</span>
												<span className="connected-dapps-meta-item">Last used: {lastUsedLabel}</span>
											</div>
										</div>
										<div className="contacts-row-actions">
											<button
												type="button"
												className="contacts-row-action contacts-row-action--danger"
												onClick={() => onDisconnect(entry.origin)}
												disabled={disconnectingOrigin === entry.origin}
												aria-label={`Disconnect ${host}`}
											>
												{disconnectingOrigin === entry.origin ? (
													<Loader2 size={16} className="animate-spin" />
												) : (
													<PlugZap size={16} />
												)}
											</button>
										</div>
									</div>
								);
							})
						)}
					</div>
				</div>
			</div>
		</>
	);
};

export default ConnectedDapps;

