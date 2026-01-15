import React from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { KeetaProvider } from '~/lib/keeta-provider';
import { queryClient } from '~/lib/query-client';
import { DEFAULT_WALLET_SETTINGS, getWalletSettings } from '~/lib/settings';
import { secureLogger } from '~/lib/secure-logger';
import { applyWalletPreferencesToDom } from '~/popup/applyWalletPreferences';
import PopupApp from '~/popup/App';

class AppErrorBoundary extends React.Component<
	{ children: React.ReactNode },
	{ hasError: boolean }
> {
	constructor(props: { children: React.ReactNode }) {
		super(props);
		this.state = { hasError: false };
	}

	static getDerivedStateFromError(): { hasError: boolean } {
		return { hasError: true };
	}

	componentDidCatch(error: unknown, errorInfo: unknown) {
		try {
			const message = error instanceof Error ? error.message : String(error);
			const stack = error instanceof Error ? error.stack : undefined;
			secureLogger.error('[AppErrorBoundary] render error', { message, stack, info: errorInfo });
		} catch {
			// Avoid throwing from the boundary
		}
	}

	render() {
		if (this.state.hasError) {
			return (
				<div className="popup-root">
					<div className="app-shell">
						<div className="journey card card--full">
							<div className="journey-navbar journey-navbar--locked">
								<div className="journey-navbar-left" />
								<div className="journey-navbar-center" />
								<div className="journey-navbar-right" />
							</div>
							<div className="journey-stage" data-direction="forward">
								<div className="journey-panel journey-panel--current">
									<section
										className="journey-section journey-section--locked"
										aria-label="Application error"
									>
										<div className="journey-loading">
											<h2 className="journey-title">Something went wrong</h2>
											<p className="journey-subtitle">Reload the wallet and try again.</p>
											<div className="journey-actions">
												<button
													type="button"
													className="action-button variant-primary"
													onClick={() => window.location.reload()}
												>
													Reload
												</button>
											</div>
										</div>
									</section>
								</div>
							</div>
						</div>
					</div>
				</div>
			);
		}
		return this.props.children;
	}
}

const App: React.FC = () => {
	const container = typeof document !== 'undefined' ? document.getElementById('root') : null;

	React.useEffect(() => {
		if (!container) return;

		container.classList.add('keeta-theme');

		const applyDefaultPreferences = () => {
			applyWalletPreferencesToDom(container, DEFAULT_WALLET_SETTINGS);
		};

		void (async () => {
			try {
				const settings = await getWalletSettings();
				applyWalletPreferencesToDom(container, settings);
			} catch (error) {
				secureLogger.warn(
					'Failed to apply saved preferences; falling back to defaults.',
					error
				);
				applyDefaultPreferences();
			}
		})();
	}, [container]);

	return (
		<QueryClientProvider client={queryClient}>
			<KeetaProvider>
				<AppErrorBoundary>
					<PopupApp />
				</AppErrorBoundary>
			</KeetaProvider>
		</QueryClientProvider>
	);
};

export default App;
