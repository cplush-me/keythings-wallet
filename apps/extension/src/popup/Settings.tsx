import React from 'react';
import {
	Check,
	ChevronDown,
	Clock,
	FileCode2,
	FileText,
	KeyRound,
	Loader2,
	LockKeyhole,
	Settings,
	ShieldCheck,
	Trash2,
	Languages,
	Type,
	PanelLeft,
	Palette,
	ChevronRight
} from 'lucide-react';
import { applyWalletPreferencesToDom } from './applyWalletPreferences';
import { CLIPBOARD_CLEAR_DELAY_MS, copyTextToClipboardSecure } from '~/lib/clipboard';
import {
	decryptSeed,
	migrateStoredSecret,
	secureStoreGet,
	secureStoreRemove
} from '~/lib/secure-store';
import { sessionManager } from '~/lib/session-manager';
import {
	DEFAULT_WALLET_SETTINGS,
	getWalletSettings,
	saveWalletSettings,
	type WalletFontFamily,
	type WalletSettings,
	type WalletTheme,
	type WalletLanguage,
	type WalletDefaultLayout
} from '~/lib/settings';
import { getActiveId, loadWallets, saveWallets, setActiveId } from '~/lib/wallet-store';
import type { WalletMeta } from '~/lib/wallet-store';
import { secureLogger } from '~/lib/secure-logger';
import { Button, Checkbox, Input, Toggle } from '@keythings/extension-ui';
import ActionButton from './components/ActionButton';
import { PopupShellAction } from './components/PopupShellAction';
import { PopupPageHeader } from './components/PopupPageHeader';


const AUTO_LOCK_OPTIONS = [1, 5, 10, 30, 60];
const MESSAGE_TIMEOUT = 4000;
const TRANSITION_DURATION = 240;
const SECRET_AUTO_SCRUB_MS = 60_000;
const REMASK_AFTER_COPY_MS = Math.min(SECRET_AUTO_SCRUB_MS, CLIPBOARD_CLEAR_DELAY_MS + 2000);
const SECRET_AUTO_SCRUB_SECONDS = Math.max(1, Math.round(SECRET_AUTO_SCRUB_MS / 1000));
const REMASK_AFTER_COPY_SECONDS = Math.max(1, Math.round(REMASK_AFTER_COPY_MS / 1000));

const HEX_PLACEHOLDER_ROWS = Array.from({ length: 4 }, () =>
	Array.from({ length: 3 }, () => '••••••••')
);

const SEED_PLACEHOLDER_WORDS = Array.from({ length: 24 }, () => '••••••••');
const CLIPBOARD_CLEAR_SECONDS = Math.max(1, Math.round(CLIPBOARD_CLEAR_DELAY_MS / 1000));

type PreferenceOption<T extends string> = { value: T; label: string; description?: string };

const THEME_OPTIONS: PreferenceOption<WalletTheme>[] = [

	{ value: 'dark', label: 'Dark' },
	{ value: 'dawn', label: 'Solarized Dawn' }
];

const LANGUAGE_OPTIONS: PreferenceOption<WalletLanguage>[] = [
	{ value: 'en', label: 'English' },
	{ value: 'es', label: 'Spanish' },
	{ value: 'fr', label: 'French' },
	{ value: 'de', label: 'German' }
];

const FONT_FAMILY_OPTIONS: PreferenceOption<WalletFontFamily>[] = [
	{ value: 'mono', label: 'Mono (Developer)' }
];

const NETWORK_OPTIONS: PreferenceOption<'test' | 'main'>[] = [
	{ value: 'test', label: 'Keeta Testnet' },
	{ value: 'main', label: 'Keeta Mainnet' }
];

const LAYOUT_OPTIONS: PreferenceOption<WalletDefaultLayout>[] = [
	{ value: 'popup', label: 'Popup' },
	{ value: 'sidepanel', label: 'Side Panel' }
];

const getOptionLabel = <T extends string>(
	options: PreferenceOption<T>[],
	value: T,
	fallback: string
): string => options.find((option) => option.value === value)?.label ?? fallback;

const getThemeLabel = (value: WalletTheme): string => getOptionLabel(THEME_OPTIONS, value, 'Solarized Dawn');
const getLanguageLabel = (value: WalletLanguage): string => getOptionLabel(LANGUAGE_OPTIONS, value, 'English');
const getFontFamilyLabel = (value: WalletFontFamily): string => {
	if (value === 'rounded') {
		return 'Roboto (Clean)';
	}
	return getOptionLabel(FONT_FAMILY_OPTIONS, value, 'Roboto (Clean)');
};
const getLayoutLabel = (value: WalletDefaultLayout): string => getOptionLabel(LAYOUT_OPTIONS, value, 'Popup');
const getNetworkLabel = (value: 'test' | 'main'): string => getOptionLabel(NETWORK_OPTIONS, value, 'Keeta Testnet');

type SettingsPanelProps = {
	onClose: () => void;
	onWalletDeleted: () => void;

	currentNetwork?: 'test' | 'main';
	onNetworkChange?: (network: 'test' | 'main') => void;
};

type ExportTarget = 'hex' | 'seed';
type SettingsView = 'overview' | 'export-hex' | 'export-seed' | 'delete';

type FeedbackState =
	| { type: 'info'; message: '' }
	| { type: 'success' | 'error'; message: string };

type ExportViewState = {
	status: 'idle' | 'processing' | 'revealed';
	error: string | null;
	value: string | null;
};

type RevealResult =
	| { success: true; value: string }
	| {
		success: false;
		reason: 'no-wallet' | 'no-secret' | 'invalid-password' | 'no-value' | 'unknown';
	};

const initialFeedback: FeedbackState = { type: 'info', message: '' };

function useFeedback() {
	const [feedback, setFeedback] = React.useState<FeedbackState>(initialFeedback);
	const timeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

	const showFeedback = React.useCallback((type: 'success' | 'error', message: string) => {
		setFeedback({ type, message });
		if (timeoutRef.current) {
			clearTimeout(timeoutRef.current);
		}
		timeoutRef.current = setTimeout(() => {
			setFeedback(initialFeedback);
		}, MESSAGE_TIMEOUT);
	}, []);

	React.useEffect(() => () => {
		if (timeoutRef.current) {
			clearTimeout(timeoutRef.current);
		}
	}, []);

	return { feedback, showFeedback, clear: () => setFeedback(initialFeedback) };
}

const formatMinutesLabel = (minutes: number) => {
	if (minutes < 60) {
		return `${minutes} minute${minutes === 1 ? '' : 's'}`;
	}
	const hours = minutes / 60;
	return `${hours} hour${hours === 1 ? '' : 's'}`;
};

const getHexRows = (value: string | null): string[][] => {
	if (!value) {
		return HEX_PLACEHOLDER_ROWS;
	}

	const normalized = value.replace(/\s+/g, '');
	const chunkSize = 8;
	const regex = new RegExp(`.{1,${chunkSize}}`, 'g');
	const chunks = normalized.match(regex) ?? [];

	if (chunks.length === 0) {
		return HEX_PLACEHOLDER_ROWS;
	}

	const rows: string[][] = [];
	for (let index = 0; index < chunks.length; index += 3) {
		const row: string[] = [];
		for (let col = 0; col < 3; col += 1) {
			row.push(chunks[index + col] ?? '••••••••');
		}
		rows.push(row);
	}

	return rows;
};

const getSeedRows = (value: string | null): string[][] => {
	const words = value ? value.trim().split(/\s+/) : SEED_PLACEHOLDER_WORDS;
	const padded = words.slice(0, 24);

	while (padded.length < 24) {
		padded.push('••••••••');
	}

	const rows: string[][] = [];
	for (let rowIndex = 0; rowIndex < 8; rowIndex += 1) {
		const row: string[] = [];
		for (let colIndex = 0; colIndex < 3; colIndex += 1) {
			const wordIndex = rowIndex * 3 + colIndex;
			row.push(padded[wordIndex] ?? '••••••••');
		}
		rows.push(row);
	}

	return rows;
};

const SettingsPanel: React.FC<SettingsPanelProps> = ({ onClose, onWalletDeleted, currentNetwork, onNetworkChange }) => {
	const [settings, setSettings] = React.useState<WalletSettings>(DEFAULT_WALLET_SETTINGS);
	const [activeWallet, setActiveWallet] = React.useState<WalletMeta | null>(null);
	const [loading, setLoading] = React.useState(true);

	// Dropdown states
	const [openDropdown, setOpenDropdown] = React.useState<string | null>(null);

	const { feedback, showFeedback, clear } = useFeedback();
	const [view, setView] = React.useState<SettingsView>('overview');
	const [previousView, setPreviousView] = React.useState<SettingsView | null>(null);
	const [direction, setDirection] = React.useState<'forward' | 'backward'>('forward');
	const [animating, setAnimating] = React.useState(false);
	const transitionTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	const hexCopyTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	const seedCopyTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	const hexRemaskTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	const seedRemaskTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

	const [hexPassword, setHexPassword] = React.useState('');
	const [seedPassword, setSeedPassword] = React.useState('');
	const [hexExport, setHexExport] = React.useState<ExportViewState>({ status: 'idle', error: null, value: null });

	const [seedExport, setSeedExport] = React.useState<ExportViewState>({ status: 'idle', error: null, value: null });
	const [hexCopyVisible, setHexCopyVisible] = React.useState(false);
	const [seedCopyVisible, setSeedCopyVisible] = React.useState(false);
	const [hexCopyConsent, setHexCopyConsent] = React.useState(false);
	const [seedCopyConsent, setSeedCopyConsent] = React.useState(false);

	const [deleteName, setDeleteName] = React.useState('');
	const [deletePassword, setDeletePassword] = React.useState('');
	const [deleteState, setDeleteState] = React.useState<{ status: 'idle' | 'processing'; error: string | null }>({
		status: 'idle',
		error: null
	});
	const hexPasswordInputId = React.useId();
	const seedPasswordInputId = React.useId();
	const deleteNameInputId = React.useId();
	const deletePasswordInputId = React.useId();
	const hexRows = React.useMemo(() => getHexRows(hexExport.value), [hexExport.value]);
	const seedRows = React.useMemo(() => getSeedRows(seedExport.value), [seedExport.value]);

	const applyPreferencesToDocument = React.useCallback(
		(next: WalletSettings) => {
			const container = document.getElementById('root');
			applyWalletPreferencesToDom(container, {
				theme: next.theme,
				language: next.language,
				fontFamily: next.fontFamily
			});
		},
		[]
	);

	const scrubExportSecrets = React.useCallback(() => {
		setHexExport((previous) => {
			if (previous.status === 'idle' && previous.error === null && previous.value === null) {
				return previous;
			}
			return { status: 'idle', error: null, value: null };
		});
		setSeedExport((previous) => {
			if (previous.status === 'idle' && previous.error === null && previous.value === null) {
				return previous;
			}
			return { status: 'idle', error: null, value: null };
		});
		setHexPassword('');
		setSeedPassword('');
		if (hexCopyTimeoutRef.current) {
			clearTimeout(hexCopyTimeoutRef.current);
			hexCopyTimeoutRef.current = null;
		}
		if (seedCopyTimeoutRef.current) {
			clearTimeout(seedCopyTimeoutRef.current);
			seedCopyTimeoutRef.current = null;
		}
		if (hexRemaskTimeoutRef.current) {
			clearTimeout(hexRemaskTimeoutRef.current);
			hexRemaskTimeoutRef.current = null;
		}
		if (seedRemaskTimeoutRef.current) {
			clearTimeout(seedRemaskTimeoutRef.current);
			seedRemaskTimeoutRef.current = null;
		}
		setHexCopyVisible(false);
		setSeedCopyVisible(false);
		setHexCopyConsent(false);
		setSeedCopyConsent(false);
	}, []);

	React.useEffect(() => {
		const load = async () => {
			try {
				const [storedSettings, wallets, activeId] = await Promise.all([
					getWalletSettings(),
					loadWallets(),
					getActiveId()
				]);

				setSettings(storedSettings);
				applyPreferencesToDocument(storedSettings);
				const wallet = wallets.find((item) => item.id === activeId) || null;
				setActiveWallet(wallet || null);
			} catch (error) {
				secureLogger.warn('Failed to load settings data:', error);
				showFeedback('error', 'Unable to load wallet settings.');
			} finally {
				setLoading(false);
			}
		};

		load();
	}, [applyPreferencesToDocument, showFeedback]);

	React.useEffect(() => {
		const handleClickOutside = (event: MouseEvent) => {
			const target = event.target as Element;
			if (!target.closest('.settings-dropdown')) {
				setOpenDropdown(null);
			}
		};

		if (!openDropdown) {
			return;
		}

		document.addEventListener('mousedown', handleClickOutside);
		return () => document.removeEventListener('mousedown', handleClickOutside);
	}, [openDropdown]);

	React.useEffect(() => {
		return () => {
			if (transitionTimeoutRef.current) {
				clearTimeout(transitionTimeoutRef.current);
			}
			scrubExportSecrets();
		};
	}, [scrubExportSecrets]);

	React.useEffect(() => {
		if (view === 'export-hex' || view === 'export-seed') {
			return;
		}
		scrubExportSecrets();
	}, [view, scrubExportSecrets]);

	React.useEffect(() => {
		if (hexExport.status !== 'revealed') {
			return;
		}
		const timer = setTimeout(() => {
			setHexExport({ status: 'idle', error: null, value: null });
			setHexCopyVisible(false);
			if (hexCopyTimeoutRef.current) {
				clearTimeout(hexCopyTimeoutRef.current);
				hexCopyTimeoutRef.current = null;
			}
		}, SECRET_AUTO_SCRUB_MS);
		return () => clearTimeout(timer);
	}, [hexExport.status, hexExport.value]);

	React.useEffect(() => {
		if (seedExport.status !== 'revealed') {
			return;
		}
		const timer = setTimeout(() => {
			setSeedExport({ status: 'idle', error: null, value: null });
			setSeedCopyVisible(false);
			if (seedCopyTimeoutRef.current) {
				clearTimeout(seedCopyTimeoutRef.current);
				seedCopyTimeoutRef.current = null;
			}
		}, SECRET_AUTO_SCRUB_MS);
		return () => clearTimeout(timer);
	}, [seedExport.status, seedExport.value]);

	React.useEffect(() => {
		if (view !== 'overview') {
			setOpenDropdown(null);
		}
		if (view !== 'export-hex') {
			setHexPassword('');
			setHexExport({ status: 'idle', error: null, value: null });
			setHexCopyVisible(false);
		}
		if (view !== 'export-seed') {
			setSeedPassword('');
			setSeedExport({ status: 'idle', error: null, value: null });
			setSeedCopyVisible(false);
		}
		if (view !== 'delete') {
			setDeleteName('');
			setDeletePassword('');
			setDeleteState({ status: 'idle', error: null });
		}
	}, [view]);

	const goToView = React.useCallback(
		(next: SettingsView) => {
			if (animating || next === view) {
				return;
			}
			if (view === 'export-hex' || view === 'export-seed') {
				scrubExportSecrets();
			}
			setOpenDropdown(null);
			setPreviousView(view);
			setView(next);
			setDirection(next === 'overview' ? 'backward' : 'forward');
			if (transitionTimeoutRef.current) {
				clearTimeout(transitionTimeoutRef.current);
			}
			setAnimating(true);
			transitionTimeoutRef.current = setTimeout(() => {
				setPreviousView(null);
				setAnimating(false);
			}, TRANSITION_DURATION);
		},
		[animating, scrubExportSecrets, view]
	);

	const handleAutoLockChange = async (value: number) => {
		try {
			const updated = await saveWalletSettings({ autoLockMinutes: value });
			setSettings(updated);
			sessionManager.setLockTimeoutMinutes(updated.autoLockMinutes);
			setOpenDropdown(null);
			showFeedback('success', `Auto-lock updated to ${formatMinutesLabel(updated.autoLockMinutes)}.`);
		} catch (error) {
			secureLogger.warn('Failed to update auto-lock duration:', error);
			showFeedback('error', 'Could not update auto-lock duration.');
		}
	};

	const handleRequirePasswordToggle = (next: boolean) => {
		(async () => {
			try {
				const updated = await saveWalletSettings({
					requirePasswordPerTransaction: next
				});
				setSettings(updated);
			} catch (error) {
				secureLogger.warn('Failed to update transaction password requirement:', error);
				showFeedback('error', 'Could not update password requirement setting.');
			}
		})();
	};

	const handleUnlockedSeedPersistenceToggle = (next: boolean) => {
		(async () => {
			try {
				if (next) {
					const confirmed = window.confirm(
						'Enabling this will keep your wallet unlocked after a browser restart on this device. Anyone who can access this browser profile may be able to transact without re-authenticating.\n\nDo you want to enable this?' 
					);
					if (!confirmed) {
						return;
					}
				}

				const updated = await saveWalletSettings({
					allowUnlockedSeedPersistence: next
				});
				setSettings(updated);
				sessionManager.setUnlockedSeedPersistence(updated.allowUnlockedSeedPersistence);
				showFeedback(
					'success',
					next
						? 'Session cache enabled on this device.'
						: 'Session cache disabled. Unlock again after restarts.'
				);
			} catch (error) {
				secureLogger.warn('Failed to update unlocked seed persistence setting:', error);
				showFeedback('error', 'Could not update session persistence setting.');
			}
		})();
	};

	// Preference Handlers
	const handleThemeSelect = (value: WalletTheme) => {
		(async () => {
			try {
				const updated = await saveWalletSettings({
					theme: value
				});
				setSettings(updated);
				applyPreferencesToDocument(updated);
				setOpenDropdown(null);
				showFeedback('success', `Theme set to ${getThemeLabel(value)}.`);
			} catch (error) {
				secureLogger.warn('Failed to update theme preference:', error);
				showFeedback('error', 'Could not update theme preference.');
			}
		})();
	};

	const handleLanguageSelect = (value: WalletLanguage) => {
		(async () => {
			try {
				const updated = await saveWalletSettings({
					language: value
				});
				setSettings(updated);
				applyPreferencesToDocument(updated);
				setOpenDropdown(null);
				showFeedback('success', `Language set to ${getLanguageLabel(value)}.`);
			} catch (error) {
				secureLogger.warn('Failed to update language preference:', error);
				showFeedback('error', 'Could not update language preference.');
			}
		})();
	};

	const handleFontFamilySelect = (value: WalletFontFamily) => {
		(async () => {
			try {
				const updated = await saveWalletSettings({
					fontFamily: value
				});
				setSettings(updated);
				applyPreferencesToDocument(updated);
				setOpenDropdown(null);
				showFeedback('success', `Font family set to ${getFontFamilyLabel(value)}.`);
			} catch (error) {
				secureLogger.warn('Failed to update font family preference:', error);
				showFeedback('error', 'Could not update font family.');
			}
		})();
	};

	const handleLayoutSelect = (value: WalletDefaultLayout) => {
		(async () => {
			try {
				const updated = await saveWalletSettings({
					defaultLayout: value
				});
				setSettings(updated);
				setOpenDropdown(null);
				showFeedback('success', `Layout set to ${getLayoutLabel(value)}.`);

				if (
					value === 'sidepanel' &&
					typeof chrome !== 'undefined' &&
					chrome.windows?.getCurrent &&
					chrome.sidePanel?.open
				) {
					try {
						const window = await chrome.windows.getCurrent();
						if (window.id) {
							await chrome.sidePanel.open({ windowId: window.id });
						}
					} catch (error) {
						secureLogger.warn('Failed to open side panel immediately:', error);
					}
				}
			} catch (error) {
				secureLogger.warn('Failed to update layout preference:', error);
				showFeedback('error', 'Could not update layout preference.');
			}
		})();
	};

	const revealSecret = React.useCallback(
		async (target: ExportTarget, password: string): Promise<RevealResult> => {
			if (!activeWallet) {
				showFeedback('error', 'No active wallet selected.');
				return { success: false, reason: 'no-wallet' };
			}
			try {
				const storedSecret = await secureStoreGet(activeWallet.id);
				if (!storedSecret) {
					showFeedback('error', 'No recovery data stored for this wallet.');
					return { success: false, reason: 'no-secret' };
				}
				try {
					const decrypted = await decryptSeed(storedSecret, password);
					await migrateStoredSecret(activeWallet.id, password, decrypted);
					const value = target === 'hex' ? decrypted.seedHex : decrypted.mnemonic;
					decrypted.seed.fill(0);
					if (!value) {
						showFeedback(
							'error',
							target === 'hex'
								? 'Unable to export the hex key for this wallet.'
								: 'No seed phrase available for this wallet.'
						);
						return { success: false, reason: 'no-value' };
					}
					return { success: true, value };
				} catch (error) {
					secureLogger.warn('Failed to unlock wallet secret:', error);
					return { success: false, reason: 'invalid-password' };
				}
			} catch (error) {
				secureLogger.warn('Failed to access wallet secret:', error);
				showFeedback('error', 'Unable to export right now. Try again later.');
				return { success: false, reason: 'unknown' };
			}
		},
		[activeWallet, showFeedback]
	);

	const handleHexSubmit = React.useCallback(
		async (event?: React.FormEvent<HTMLFormElement>) => {
			event?.preventDefault();
			if (hexExport.status === 'processing') {
				return;
			}
			if (hexPassword.trim().length === 0) {
				setHexExport({ status: 'idle', error: 'Password is required.', value: null });
				return;
			}
			setHexExport({ status: 'processing', error: null, value: null });
			const result = await revealSecret('hex', hexPassword);
			if (result.success) {
				setHexExport({ status: 'revealed', error: null, value: result.value });
				setHexPassword('');
				return;
			}
			switch (result.reason) {
				case 'invalid-password':
					setHexExport({ status: 'idle', error: 'Incorrect password. Try again.', value: null });
					break;
				case 'no-wallet':
					goToView('overview');
					setHexExport({ status: 'idle', error: null, value: null });
					break;
				default:
					setHexExport({ status: 'idle', error: null, value: null });
					break;
			}
		},
		[goToView, hexExport.status, hexPassword, revealSecret]
	);

	const handleSeedSubmit = React.useCallback(
		async (event?: React.FormEvent<HTMLFormElement>) => {
			event?.preventDefault();
			if (seedExport.status === 'processing') {
				return;
			}
			if (seedPassword.trim().length === 0) {
				setSeedExport({ status: 'idle', error: 'Password is required.', value: null });
				return;
			}
			setSeedExport({ status: 'processing', error: null, value: null });
			const result = await revealSecret('seed', seedPassword);
			if (result.success) {
				setSeedExport({ status: 'revealed', error: null, value: result.value });
				setSeedPassword('');
				// Suppress global success toast on reveal to keep UI minimal
				return;
			}
			switch (result.reason) {
				case 'invalid-password':
					setSeedExport({ status: 'idle', error: 'Incorrect password. Try again.', value: null });
					break;
				case 'no-wallet':
					goToView('overview');
					setSeedExport({ status: 'idle', error: null, value: null });
					break;
				default:
					setSeedExport({ status: 'idle', error: null, value: null });
					break;
			}
		},
		[goToView, revealSecret, seedExport.status, seedPassword]
	);

	const handleCopySecret = React.useCallback(
		async (target: ExportTarget) => {
			const exportState = target === 'hex' ? hexExport : seedExport;
			const consentGranted = target === 'hex' ? hexCopyConsent : seedCopyConsent;
			if (exportState.status !== 'revealed' || !exportState.value) {
				return;
			}
			if (!consentGranted) {
				showFeedback('error', 'Enable clipboard copy by acknowledging the warning below.');
				return;
			}
			try {
				await copyTextToClipboardSecure(exportState.value, {
					clearDelayMs: CLIPBOARD_CLEAR_DELAY_MS,
					onClearFailure: (error) => {
						secureLogger.warn('Failed to clear clipboard automatically:', error);
						showFeedback('error', 'Clipboard was not cleared automatically. Please wipe it manually.');
						scrubExportSecrets();
					}
				});
				// Suppress global toast; we use inline overlay on the table (like Create Wallet flow)
				if (target === 'hex') {
					if (hexCopyTimeoutRef.current) {
						clearTimeout(hexCopyTimeoutRef.current);
					}
					setHexCopyVisible(true);
					hexCopyTimeoutRef.current = setTimeout(() => {
						setHexCopyVisible(false);
					}, 2000);
				} else {
					if (seedCopyTimeoutRef.current) {
						clearTimeout(seedCopyTimeoutRef.current);
					}
					setSeedCopyVisible(true);
					seedCopyTimeoutRef.current = setTimeout(() => {
						setSeedCopyVisible(false);
					}, 2000);
				}
				const remaskRef = target === 'hex' ? hexRemaskTimeoutRef : seedRemaskTimeoutRef;
				if (remaskRef.current) {
					clearTimeout(remaskRef.current);
				}
				remaskRef.current = setTimeout(() => {
					scrubExportSecrets();
				}, REMASK_AFTER_COPY_MS);
			} catch (error) {
				secureLogger.warn('Failed to copy export value:', error);
				showFeedback('error', 'Unable to copy to clipboard.');
			}
		},
		[
			hexCopyConsent,
			hexExport,
			scrubExportSecrets,
			seedCopyConsent,
			seedExport,
			showFeedback
		]
	);

	const handleDeleteSubmit = React.useCallback(
		async (event?: React.FormEvent<HTMLFormElement>) => {
			event?.preventDefault();
			if (deleteState.status === 'processing') {
				return;
			}
			if (!activeWallet) {
				showFeedback('error', 'No active wallet to delete.');
				goToView('overview');
				return;
			}
			const trimmedName = deleteName.trim();
			if (trimmedName !== activeWallet.name) {
				setDeleteState({ status: 'idle', error: `Type "${activeWallet.name}" to confirm deletion.` });
				return;
			}
			if (deletePassword.trim().length === 0) {
				setDeleteState({ status: 'idle', error: 'Password is required.' });
				return;
			}
			setDeleteState({ status: 'processing', error: null });
			try {
				const storedSecret = await secureStoreGet(activeWallet.id);
				if (!storedSecret) {
					setDeleteState({ status: 'idle', error: 'No recovery data stored for this wallet.' });
					return;
				}
				try {
					const decrypted = await decryptSeed(storedSecret, deletePassword);
					await migrateStoredSecret(activeWallet.id, deletePassword, decrypted);
					decrypted.seed.fill(0);
				} catch (error) {
					secureLogger.warn('Failed to verify password before deletion:', error);
					setDeleteState({ status: 'idle', error: 'Incorrect password. Try again.' });
					return;
				}

				const [wallets, activeId] = await Promise.all([loadWallets(), getActiveId()]);
				const remaining = wallets.filter((wallet) => wallet.id !== activeWallet.id);
				await Promise.all([
					saveWallets(remaining),
					secureStoreRemove(activeWallet.id),
					setActiveId(remaining.length > 0 ? remaining[0].id : null)
				]);

				if (activeId === activeWallet.id) {
					showFeedback('success', 'Wallet deleted from this device.');
					onWalletDeleted();
					return;
				}

				setActiveWallet(remaining.length > 0 ? remaining[0] : null);
				setDeleteName('');
				setDeletePassword('');
				setDeleteState({ status: 'idle', error: null });
				showFeedback('success', 'Wallet deleted from this device.');
				goToView('overview');
			} catch (error) {
				secureLogger.warn('Failed to delete wallet:', error);
				setDeleteState({ status: 'idle', error: 'Unable to delete wallet. Try again.' });
			}
		},
		[activeWallet, deleteName, deletePassword, deleteState.status, goToView, onWalletDeleted, showFeedback]
	);

	const handleExportHex = () => {
		if (!activeWallet) {
			showFeedback('error', 'No active wallet selected.');
			return;
		}
		setHexPassword('');
		setHexExport({ status: 'idle', error: null, value: null });
		setHexCopyVisible(false);
		goToView('export-hex');
	};

	const handleExportSeedPhrase = async () => {
		if (!activeWallet) {
			showFeedback('error', 'No active wallet selected.');
			return;
		}

		// Check if BIP-39 seed phrase exists
		try {
			const storedSecret = await secureStoreGet(activeWallet.id);
			if (!storedSecret) {
				return;
			}
		} catch (error) {
			secureLogger.warn('Failed to check for BIP-39 seed phrase:', error);
			return;
		}

		setSeedPassword('');
		setSeedExport({ status: 'idle', error: null, value: null });
		setSeedCopyVisible(false);
		goToView('export-seed');
	};

	const handleDeleteWallet = () => {
		if (!activeWallet) {
			showFeedback('error', 'No active wallet to delete.');
			return;
		}
		setDeleteName('');
		setDeletePassword('');
		setDeleteState({ status: 'idle', error: null });
		goToView('delete');
	};

	const handleBack = () => {
		if (view !== 'overview') {
			clear();
			goToView('overview');
			return;
		}
		clear();
		scrubExportSecrets();
		onClose();
	};

	const toggleDropdown = (id: string) => {
		setOpenDropdown(current => current === id ? null : id);
	};

	const renderDropdown = <T extends string>(
		id: string,
		options: PreferenceOption<T>[],
		currentValue: T,
		onSelect: (value: T) => void,
		icon: React.ReactNode,
		label: string
	) => {
		const isOpen = openDropdown === id;
		return (
			<div className="settings-dropdown">
				<Button
					type="button"
					className="settings-dropdown-trigger"
					onClick={() => toggleDropdown(id)}
					variant="surface"
				>
					<div className="settings-dropdown-content">
						{icon}
						<span>{label}</span>
						<ChevronDown
							size={16}
							className={`settings-dropdown-chevron ${isOpen ? 'settings-dropdown-chevron--open' : ''}`}
						/>
					</div>
				</Button>
				{isOpen && (
					<div className="settings-dropdown-menu">
						{options.map((option) => (
							<Button
								key={option.value}
								type="button"
								className={`settings-dropdown-option ${currentValue === option.value ? 'settings-dropdown-option--selected' : ''}`}
								onClick={() => {
									onSelect(option.value);
								}}
								variant="surface"
							>
								{icon && React.cloneElement(icon as React.ReactElement<{ className?: string }>, { className: 'settings-dropdown-option-icon' })}
								<div className="settings-dropdown-option-text">
									<span className="settings-dropdown-option-name">{option.label}</span>
								</div>
							</Button>
						))}
					</div>
				)}
			</div>
		);
	};

	const renderOverview = () => (
		<div className="wallet-settings-scroll">
			{loading ? (
				<div className="wallet-settings-loading">
					<Loader2 size={20} className="animate-spin" aria-hidden="true" />
					<span>Loading settings…</span>
				</div>
			) : (
				<div className="wallet-settings-groups">
					{/* General Section */}
					<div className="settings-section">
						<header>
							<h3>General</h3>
						</header>

						{/* Network */}
						{currentNetwork && onNetworkChange && (
							<div className="settings-toggle">
								<div className="settings-toggle-text">
									<span>Network</span>
									<p>Switch between Testnet and Mainnet.</p>
								</div>
								{renderDropdown(
									'network',
									NETWORK_OPTIONS,
									currentNetwork,
									onNetworkChange,
									<div className={`network-status-dot ${currentNetwork === 'main' ? 'bg-green-500' : 'bg-yellow-500'}`} style={{ width: 8, height: 8, borderRadius: '50%', marginRight: 8 }} />,
									getNetworkLabel(currentNetwork)
								)}
							</div>
						)}

						{/* Theme */}
						<div className="settings-toggle">
							<div className="settings-toggle-text">
								<span>Theme</span>
								<p>Choose a theme for the wallet UI.</p>
							</div>
							{renderDropdown(
								'theme',
								THEME_OPTIONS,
								settings.theme,
								handleThemeSelect,
								<Palette size={16} className="settings-dropdown-icon" />,
								getThemeLabel(settings.theme)
							)}
						</div>

						{/* Layout */}
						<div className="settings-toggle">
							<div className="settings-toggle-text">
								<span>Layout</span>
								<p>Choose how the wallet opens.</p>
							</div>
							{renderDropdown(
								'layout',
								LAYOUT_OPTIONS,
								settings.defaultLayout,
								handleLayoutSelect,
								<PanelLeft size={16} className="settings-dropdown-icon" />,
								getLayoutLabel(settings.defaultLayout)
							)}
						</div>

						{/* Language */}
						<div className="settings-toggle">
							<div className="settings-toggle-text">
								<span>Language</span>
								<p>Choose your preferred language.</p>
							</div>
							{renderDropdown(
								'language',
								LANGUAGE_OPTIONS,
								settings.language,
								handleLanguageSelect,
								<Languages size={16} className="settings-dropdown-icon" />,
								getLanguageLabel(settings.language)
							)}
						</div>

						{/* Font Family */}
						<div className="settings-toggle">
							<div className="settings-toggle-text">
								<span>Font Family</span>
								<p>Pick the typeface you want.</p>
							</div>
							{renderDropdown(
								'fontFamily',
								FONT_FAMILY_OPTIONS,
								settings.fontFamily,
								handleFontFamilySelect,
								<Type size={16} className="settings-dropdown-icon" />,
								getFontFamilyLabel(settings.fontFamily)
							)}
						</div>
					</div>

					{/* Security Section */}
					<div className="settings-section">
						<header>
							<h3>Security</h3>
						</header>

						<div className="settings-toggle">
							<div className="settings-toggle-text">
								<span>Auto-lock</span>
								<p>Timer to lock wallet after inactivity.</p>
							</div>
							<div className="settings-dropdown">
								<Button
									type="button"
									className="settings-dropdown-trigger"
									onClick={() => toggleDropdown('autolock')}
									variant="surface"
								>
									<div className="settings-dropdown-content">
										<Clock size={16} className="settings-dropdown-icon" />
										<span>{formatMinutesLabel(settings.autoLockMinutes)}</span>
										<ChevronDown
											size={16}
											className={`settings-dropdown-chevron ${openDropdown === 'autolock' ? 'settings-dropdown-chevron--open' : ''}`}
										/>
									</div>
								</Button>
								{openDropdown === 'autolock' && (
									<div className="settings-dropdown-menu">
										{AUTO_LOCK_OPTIONS.map((option) => (
											<Button
												key={option}
												type="button"
												className={`settings-dropdown-option ${settings.autoLockMinutes === option ? 'settings-dropdown-option--selected' : ''}`}
												onClick={() => handleAutoLockChange(option)}
												variant="surface"
											>
												<Clock size={16} className="settings-dropdown-option-icon" />
												<div className="settings-dropdown-option-text">
													<span className="settings-dropdown-option-name">{formatMinutesLabel(option)}</span>
												</div>
											</Button>
										))}
									</div>
								)}
							</div>
						</div>

						<div className="settings-toggle">
							<div className="settings-toggle-text">
								<span>Password per transaction</span>
								<p>Require password for sending.</p>
							</div>
							<Toggle
								aria-label="Require password per transaction"
								checked={settings.requirePasswordPerTransaction}
								onCheckedChange={handleRequirePasswordToggle}
							/>
						</div>

						<div className="settings-toggle">
							<div className="settings-toggle-text">
								<span>Stay unlocked after restart</span>
								<p>Warning: This option reduces security. If enabled, your wallet will remain unlocked after a browser restart on this device.</p>
							</div>
							<Toggle
								aria-label="Stay unlocked after restart"
								checked={settings.allowUnlockedSeedPersistence}
								onCheckedChange={handleUnlockedSeedPersistenceToggle}
							/>
						</div>
					</div>

					{/* Data & Privacy Section */}
					<div className="settings-section">
						<header>
							<h3>Data & Privacy</h3>
						</header>
						<div className="settings-actions">
							<ActionButton
								type="button"
								label="Export hex key"
								icon={<FileCode2 size={16} />}
								variant="outline"
								fullWidth
								align="center"
								onClick={handleExportHex}
							/>
							<ActionButton
								type="button"
								label="Export seed phrase"
								icon={<FileText size={16} />}
								variant="outline"
								fullWidth
								align="center"
								onClick={handleExportSeedPhrase}
							/>
						</div>
					</div>

					{/* Danger Zone */}
					<div className="settings-section settings-section--danger">
						<header>
							<h3 className="text-danger">Danger Zone</h3>
						</header>
						<p>Irreversible actions.</p>
						<ActionButton
							type="button"
							label="Delete current wallet"
							icon={<Trash2 size={16} />}
							variant="danger"
							fullWidth
							align="center"
							onClick={handleDeleteWallet}
						/>
					</div>

				</div>
			)}
		</div>
	);

	const renderExportView = (target: ExportTarget) => {
		const isHex = target === 'hex';
		const exportState = isHex ? hexExport : seedExport;
		const password = isHex ? hexPassword : seedPassword;
		const setPassword = isHex ? setHexPassword : setSeedPassword;
		const setExportState = isHex ? setHexExport : setSeedExport;
		const passwordInputId = isHex ? hexPasswordInputId : seedPasswordInputId;
		const isProcessing = exportState.status === 'processing';
		const copyVisible = isHex ? hexCopyVisible : seedCopyVisible;
		const copyConsent = isHex ? hexCopyConsent : seedCopyConsent;
		const setCopyConsent = isHex ? setHexCopyConsent : setSeedCopyConsent;
		const secretRevealed = exportState.status === 'revealed';
		const copyEnabled = secretRevealed && copyConsent;
		const label = isHex ? 'hex key' : 'seed phrase';
		const rows = isHex ? hexRows : seedRows;

		return (
			<div className="wallet-settings-scroll">
				<div className="settings-page">
					<div className="settings-page-header settings-page-header--center">
						<h2>Export {label}</h2>
						<p>Enter your password to reveal the {label}. Copy it only when you are ready.</p>
					</div>

					<div className="settings-secret-section">
						<div
							className={`settings-secret-table ${exportState.status === 'revealed' ? '' : 'settings-secret-table--locked'
							}`}
						>
							<div className="table-container">
								<table
									className={`mnemonic-table ${copyEnabled ? 'mnemonic-table--clickable' : ''}`}
									{...(copyEnabled
										? { onClick: () => { void handleCopySecret(isHex ? 'hex' : 'seed'); } }
										: {})}
									title={
										copyEnabled
											? `Click to copy ${label} (clipboard clears in ${CLIPBOARD_CLEAR_SECONDS}s)`
											: secretRevealed && !copyConsent
												? 'Enable clipboard copy below to allow copying'
												: undefined
									}
									aria-hidden={!secretRevealed}
									tabIndex={secretRevealed ? undefined : -1}
									data-sensitive="true"
								>
									<tbody>
										{rows.map((row, rowIndex) => (
											<tr key={`${label}-row-${rowIndex}`}>
												{row.map((value, colIndex) => (
													<td
														key={`${label}-cell-${rowIndex}-${colIndex}`}
														className={`mnemonic-cell ${isHex ? 'mnemonic-cell--hex' : ''}`}
													>
														{isHex ? (
															<span className="settings-secret-chunk">{value}</span>
														) : (
															<>
																<span className="mnemonic-index">{String(rowIndex * 3 + colIndex + 1).padStart(2, '0')}</span>
																<span className="mnemonic-word">{value}</span>
															</>
														)}
													</td>
												))}
											</tr>
										))}
									</tbody>
								</table>
								{secretRevealed && copyVisible ? (
									<div className="table-copy-notification">
										<Check size={12} />
										Copied. Clipboard clears in {CLIPBOARD_CLEAR_SECONDS}s
									</div>
								) : null}
							</div>
							{!secretRevealed ? (
								<div className="settings-secret-overlay" role="status" aria-live="polite">
									<LockKeyhole size={16} />
									<span>Enter password to reveal the {label}.</span>
								</div>
							) : null}
						</div>
					</div>

					{secretRevealed ? (
						<>
							<div className="settings-page-warning" role="alert">
								<Checkbox
									className="settings-modal-label"
									checked={copyConsent}
									onCheckedChange={setCopyConsent}
									aria-label={`Enable clipboard copy for the ${label}`}
									label="Enable clipboard copy for this export."
									description={`Secrets auto-reveal for ${SECRET_AUTO_SCRUB_SECONDS}s, re-mask after ${REMASK_AFTER_COPY_SECONDS}s of copying. Clipboard clears in ${CLIPBOARD_CLEAR_SECONDS}s but may be captured by other applications. Only turn this on when you actively need to paste the ${label} and disable it when finished.`}
								/>
							</div>
						</>
					) : (
						<form
							className="settings-page-form"
							onSubmit={isHex ? handleHexSubmit : handleSeedSubmit}
							autoComplete="off"
						>
							<div className="settings-form-row">
								<label className="settings-modal-label" htmlFor={passwordInputId}>
									Wallet password
								</label>
							</div>
							<Input
								id={passwordInputId}
								className="settings-input"
								type="password"
								value={password}
								onChange={(event) => {
									setPassword(event.target.value);
									if (exportState.error) {
										setExportState({ status: 'idle', error: null, value: exportState.value });
									}
								}}
								autoComplete="current-password"
								disabled={isProcessing}
							/>
							{exportState.error ? <p className="settings-modal-error">{exportState.error}</p> : null}
							<div className="settings-page-actions">
								<Button
									type="submit"
									className="settings-modal-button settings-modal-button--primary"
									disabled={isProcessing}
									variant="primary"
								>
									{isProcessing ? (
										<>
											<Loader2 size={16} className="animate-spin" />
											<span>Unlocking…</span>
										</>
									) : (
										<>
											{isHex ? <KeyRound size={16} /> : <FileText size={16} />}
											<span>Show {label}</span>
										</>
									)}
								</Button>
							</div>
						</form>
					)}
					{/* No separate copy button — table click handles copy for both hex and seed */}
				</div>
			</div>
		);
	};

	const renderDeleteView = () => {
		if (!activeWallet) {
			return (
				<div className="wallet-settings-scroll">
					<div className="settings-page">
						<div className="settings-page-header settings-page-header--danger">
							<h2>No wallet selected</h2>
							<p>Select a wallet before attempting to delete it.</p>
						</div>
					</div>
				</div>
			);
		}

		return (
			<div className="wallet-settings-scroll">
				<div className="settings-page">
					<div className="settings-page-header settings-page-header--danger settings-page-header--center">
						<h2>Delete wallet</h2>
						<p>
							This removes the wallet from this device only. Make sure you have securely backed up your keys before
							continuing.
						</p>
					</div>
					<div className="settings-page-warning">
						Type “{activeWallet.name}” below and confirm with your password to delete the wallet from this device.
					</div>
					<form className="settings-page-form" onSubmit={handleDeleteSubmit} autoComplete="off">
						<label className="settings-modal-label" htmlFor={deleteNameInputId}>
							Wallet name
						</label>
						<Input
							id={deleteNameInputId}
							className="settings-input"
							type="text"
							value={deleteName}
							onChange={(event) => {
								setDeleteName(event.target.value);
								if (deleteState.error) {
									setDeleteState({ status: 'idle', error: null });
								}
							}}
							placeholder={activeWallet.name}
							disabled={deleteState.status === 'processing'}
						/>
						<label className="settings-modal-label" htmlFor={deletePasswordInputId}>
							Wallet password
						</label>
						<Input
							id={deletePasswordInputId}
							className="settings-input"
							type="password"
							value={deletePassword}
							onChange={(event) => {
								setDeletePassword(event.target.value);
								if (deleteState.error) {
									setDeleteState({ status: 'idle', error: null });
								}
							}}
							autoComplete="current-password"
							disabled={deleteState.status === 'processing'}
						/>
						{deleteState.error ? <p className="settings-modal-error">{deleteState.error}</p> : null}
						<div className="settings-page-actions">
							<Button
								type="submit"
								className="settings-modal-button settings-modal-button--danger"
								disabled={deleteState.status === 'processing'}
								variant="danger"
							>
								{deleteState.status === 'processing' ? (
									<>
										<Loader2 size={16} className="animate-spin" />
										<span>Deleting…</span>
									</>
								) : (
									<>
										<Trash2 size={16} />
										<span>Delete wallet</span>
									</>
								)}
							</Button>
						</div>
					</form>
				</div>
			</div>
		);
	};

	const renderView = (targetView: SettingsView) => {
		switch (targetView) {
			case 'overview':
				return renderOverview();
			case 'export-hex':
				return renderExportView('hex');
			case 'export-seed':
				return renderExportView('seed');
			case 'delete':
				return renderDeleteView();
			default:
				return null;
		}
	};

	return (
		<PopupShellAction
			onBack={handleBack}
		>
			<div className="wallet-settings">
				{view === 'overview' && (
					<PopupPageHeader
						title="Settings"
						subtitle="Manage preferences and security"
					/>
				)}

				{feedback.type !== 'info' && feedback.message ? (
					<div className={`journey-feedback journey-feedback--${feedback.type}`} role="status">
						{feedback.message}
					</div>
				) : null}

				<section
					className={`wallet-settings-section ${view === 'export-hex'
						? 'wallet-settings-section--export-hex'
						: view === 'overview'
							? 'wallet-settings-section--overview'
							: view === 'export-seed'
								? 'wallet-settings-section--export-seed'
								: view === 'delete'
									? 'wallet-settings-section--delete'
									: ''
					}`}
					aria-label="Wallet settings"
				>
					<div className="wallet-settings-shell">
						<div
							className={`wallet-settings-stage ${animating ? 'wallet-settings-stage--animating' : ''
							}`}
							data-direction={animating ? direction : undefined}
						>
							<div className="wallet-settings-panel wallet-settings-panel--current">{renderView(view)}</div>
							{previousView ? (
								<div className="wallet-settings-panel wallet-settings-panel--previous">{renderView(previousView)}</div>
							) : null}
						</div>
					</div>
				</section>
			</div>
		</PopupShellAction>
	);
};

export default SettingsPanel;