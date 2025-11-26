import React from 'react';
import {
  Settings,
  Languages,
  Type,
  ChevronLeft,
  Loader2,
  ChevronDown,
  PanelLeft,
} from 'lucide-react';

import {
  DEFAULT_WALLET_SETTINGS,
  getWalletSettings,
  saveWalletSettings,
  type WalletFontFamily,
  type WalletLanguage,
  type WalletSettings,
  type WalletTheme,
  type WalletDefaultLayout,
} from '~/lib/settings';
import { secureLogger } from '~/lib/secure-logger';
import { Button } from '~/components/ui';
import { applyWalletPreferencesToDom } from './applyWalletPreferences';
import './pages/settings.css';

type PreferencesProps = {
  onClose: () => void;
};

type FeedbackState =
  | { type: 'info'; message: '' }
  | { type: 'success' | 'error'; message: string };

const initialFeedback: FeedbackState = { type: 'info', message: '' };

type PreferenceDropdown = 'theme' | 'language' | 'fontFamily' | 'layout';
type PreferenceOption<T extends string> = { value: T; label: string; description?: string };

const THEME_OPTIONS: PreferenceOption<WalletTheme>[] = [
  { value: 'light', label: 'Light' },
  { value: 'midnight', label: 'Midnight Neon' },
  { value: 'dawn', label: 'Solarized Dawn' },
];

const LANGUAGE_OPTIONS: PreferenceOption<WalletLanguage>[] = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Spanish' },
  { value: 'fr', label: 'French' },
  { value: 'de', label: 'German' },
];

const FONT_FAMILY_OPTIONS: PreferenceOption<WalletFontFamily>[] = [
  { value: 'roboto', label: 'Roboto (Clean)' },
  { value: 'mono', label: 'Mono (Developer)' },
];

const LAYOUT_OPTIONS: PreferenceOption<WalletDefaultLayout>[] = [
  { value: 'popup', label: 'Popup' },
  { value: 'sidepanel', label: 'Side Panel' },
];

const getOptionLabel = <T extends string>(
  options: PreferenceOption<T>[],
  value: T,
  fallback: string,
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
    }, 4000);
  }, []);

  React.useEffect(() => () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }
  }, []);

  return {
    feedback,
    showFeedback,
    clear: () => setFeedback(initialFeedback),
  };
}

export default function Preferences({ onClose }: PreferencesProps) {
  const [settings, setSettings] = React.useState<WalletSettings>(DEFAULT_WALLET_SETTINGS);
  const [loading, setLoading] = React.useState(true);
  const { feedback, showFeedback, clear } = useFeedback();
  const [openDropdown, setOpenDropdown] = React.useState<PreferenceDropdown | null>(null);

  const applyPreferencesToDocument = React.useCallback(
    (next: WalletSettings) => {
      const container = document.getElementById('root');
      applyWalletPreferencesToDom(container, {
        theme: next.theme,
        language: next.language,
        fontFamily: next.fontFamily,
      });
    },
    [],
  );

  // Load settings on mount
  React.useEffect(() => {
    const loadSettings = async () => {
      try {
        const loaded = await getWalletSettings();
        setSettings(loaded);
        applyPreferencesToDocument(loaded);
      } catch (error) {
        secureLogger.warn('Failed to load wallet settings:', error);
        showFeedback('error', 'Could not load preferences.');
      } finally {
        setLoading(false);
      }
    };

    void loadSettings();
  }, [applyPreferencesToDocument, showFeedback]);

  React.useEffect(() => {
    if (loading) {
      return;
    }
    applyPreferencesToDocument(settings);
  }, [applyPreferencesToDocument, loading, settings]);

  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Element;
      if (!target.closest('.settings-dropdown')) {
        setOpenDropdown(null);
      }
    };

    if (!openDropdown) {
      return undefined;
    }

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openDropdown]);

  const handleThemeSelect = (value: WalletTheme) => {
    (async () => {
      try {
        const updated = await saveWalletSettings({
          theme: value,
        });
        setSettings(updated);
        applyPreferencesToDocument(updated);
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
          language: value,
        });
        setSettings(updated);
        applyPreferencesToDocument(updated);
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
          fontFamily: value,
        });
        setSettings(updated);
        applyPreferencesToDocument(updated);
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
          defaultLayout: value,
        });
        setSettings(updated);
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

  const handleDropdownToggle = (dropdown: PreferenceDropdown) => {
    setOpenDropdown((current) => (current === dropdown ? null : dropdown));
  };

  const handleBack = () => {
    clear();
    onClose();
  };

  const renderPreferenceGroups = () => (
    <div className="wallet-settings-groups">
      <div className="wallet-settings-item">
        <header>
          <Settings size={16} />
          <h3>Theme</h3>
        </header>
        <div className="settings-toggle">
          <div className="settings-toggle-text">
            <p>Choose a theme for the wallet UI.</p>
          </div>
          <div className="settings-dropdown">
            <Button
              type="button"
              className="settings-dropdown-trigger"
              onClick={() => handleDropdownToggle('theme')}
              variant="surface"
              size="compact"
              aria-label="Select wallet theme"
              aria-haspopup="listbox"
              aria-expanded={openDropdown === 'theme'}
              disabled={loading}
            >
              <div className="settings-dropdown-content">
                <Settings size={16} className="settings-dropdown-icon" />
                <span>{getThemeLabel(settings.theme)}</span>
                <ChevronDown
                  size={16}
                  className={`settings-dropdown-chevron ${openDropdown === 'theme' ? 'settings-dropdown-chevron--open' : ''}`}
                />
              </div>
            </Button>
            {openDropdown === 'theme' && (
              <div className="settings-dropdown-menu" role="listbox" aria-label="Wallet theme options">
                {THEME_OPTIONS.map((option) => (
                  <Button
                    key={option.value}
                    type="button"
                    className={`settings-dropdown-option ${
                      settings.theme === option.value ? 'settings-dropdown-option--selected' : ''
                    }`}
                    onClick={() => {
                      if (settings.theme !== option.value) {
                        handleThemeSelect(option.value);
                      }
                      setOpenDropdown(null);
                    }}
                    variant="surface"
                    size="compact"
                    role="option"
                    aria-selected={settings.theme === option.value}
                  >
                    <Settings size={16} className="settings-dropdown-option-icon" />
                    <div className="settings-dropdown-option-text">
                      <span className="settings-dropdown-option-name">{option.label}</span>
                    </div>
                  </Button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="wallet-settings-item">
        <header>
          <PanelLeft size={16} />
          <h3>Layout</h3>
        </header>
        <div className="settings-toggle">
          <div className="settings-toggle-text">
            <p>Choose how the wallet opens by default.</p>
          </div>
          <div className="settings-dropdown">
            <Button
              type="button"
              className="settings-dropdown-trigger"
              onClick={() => handleDropdownToggle('layout')}
              variant="surface"
              size="compact"
              aria-label="Select wallet layout"
              aria-haspopup="listbox"
              aria-expanded={openDropdown === 'layout'}
              disabled={loading}
            >
              <div className="settings-dropdown-content">
                <PanelLeft size={16} className="settings-dropdown-icon" />
                <span>{getLayoutLabel(settings.defaultLayout)}</span>
                <ChevronDown
                  size={16}
                  className={`settings-dropdown-chevron ${
                    openDropdown === 'layout' ? 'settings-dropdown-chevron--open' : ''
                  }`}
                />
              </div>
            </Button>
            {openDropdown === 'layout' && (
              <div className="settings-dropdown-menu" role="listbox" aria-label="Wallet layout options">
                {LAYOUT_OPTIONS.map((option) => (
                  <Button
                    key={option.value}
                    type="button"
                    className={`settings-dropdown-option ${
                      settings.defaultLayout === option.value ? 'settings-dropdown-option--selected' : ''
                    }`}
                    onClick={() => {
                      if (settings.defaultLayout !== option.value) {
                        handleLayoutSelect(option.value);
                      }
                      setOpenDropdown(null);
                    }}
                    variant="surface"
                    size="compact"
                    role="option"
                    aria-selected={settings.defaultLayout === option.value}
                  >
                    <PanelLeft size={16} className="settings-dropdown-option-icon" />
                    <div className="settings-dropdown-option-text">
                      <span className="settings-dropdown-option-name">{option.label}</span>
                    </div>
                  </Button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="wallet-settings-item">
        <header>
          <Languages size={16} />
          <h3>Language</h3>
        </header>
        <div className="settings-toggle">
          <div className="settings-toggle-text">
            <p>Choose your preferred language for prompts and labels.</p>
          </div>
          <div className="settings-dropdown">
            <Button
              type="button"
              className="settings-dropdown-trigger"
              onClick={() => handleDropdownToggle('language')}
              variant="surface"
              size="compact"
              aria-label="Select language"
              aria-haspopup="listbox"
              aria-expanded={openDropdown === 'language'}
              disabled={loading}
            >
              <div className="settings-dropdown-content">
                <Languages size={16} className="settings-dropdown-icon" />
                <span>{getLanguageLabel(settings.language)}</span>
                <ChevronDown
                  size={16}
                  className={`settings-dropdown-chevron ${openDropdown === 'language' ? 'settings-dropdown-chevron--open' : ''}`}
                />
              </div>
            </Button>
            {openDropdown === 'language' && (
              <div className="settings-dropdown-menu" role="listbox" aria-label="Language options">
                {LANGUAGE_OPTIONS.map((option) => (
                  <Button
                    key={option.value}
                    type="button"
                    className={`settings-dropdown-option ${
                      settings.language === option.value ? 'settings-dropdown-option--selected' : ''
                    }`}
                    onClick={() => {
                      if (settings.language !== option.value) {
                        handleLanguageSelect(option.value);
                      }
                      setOpenDropdown(null);
                    }}
                    variant="surface"
                    size="compact"
                    role="option"
                    aria-selected={settings.language === option.value}
                  >
                    <Languages size={16} className="settings-dropdown-option-icon" />
                    <div className="settings-dropdown-option-text">
                      <span className="settings-dropdown-option-name">{option.label}</span>
                    </div>
                  </Button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="wallet-settings-item">
        <header>
          <Type size={16} />
          <h3>Font family</h3>
        </header>
        <div className="settings-toggle">
          <div className="settings-toggle-text">
            <p>Pick the typeface you want the wallet to use.</p>
          </div>
          <div className="settings-dropdown">
            <Button
              type="button"
              className="settings-dropdown-trigger"
              onClick={() => handleDropdownToggle('fontFamily')}
              variant="surface"
              size="compact"
              aria-label="Select font family"
              aria-haspopup="listbox"
              aria-expanded={openDropdown === 'fontFamily'}
              disabled={loading}
            >
              <div className="settings-dropdown-content">
                <Type size={16} className="settings-dropdown-icon" />
                <span>{getFontFamilyLabel(settings.fontFamily)}</span>
                <ChevronDown
                  size={16}
                  className={`settings-dropdown-chevron ${openDropdown === 'fontFamily' ? 'settings-dropdown-chevron--open' : ''}`}
                />
              </div>
            </Button>
            {openDropdown === 'fontFamily' && (
              <div className="settings-dropdown-menu" role="listbox" aria-label="Font family options">
                {FONT_FAMILY_OPTIONS.map((option) => (
                  <Button
                    key={option.value}
                    type="button"
                    className={`settings-dropdown-option ${
                      settings.fontFamily === option.value ? 'settings-dropdown-option--selected' : ''
                    }`}
                    onClick={() => {
                      if (settings.fontFamily !== option.value) {
                        handleFontFamilySelect(option.value);
                      }
                      setOpenDropdown(null);
                    }}
                    variant="surface"
                    size="compact"
                    role="option"
                    aria-selected={settings.fontFamily === option.value}
                  >
                    <Type size={16} className="settings-dropdown-option-icon" />
                    <div className="settings-dropdown-option-text">
                      <span className="settings-dropdown-option-name">{option.label}</span>
                    </div>
                  </Button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="wallet-settings">
      <div className="wallet-settings-navbar">
        <div className="wallet-settings-navbar-left">
          <Button type="button" className="back-chip" onClick={handleBack} variant="ghost" size="compact">
            <ChevronLeft size={14} />
            <span>Back</span>
          </Button>
        </div>
        <div className="wallet-settings-navbar-center" />
        <div className="wallet-settings-navbar-right">
          <div className="wallet-settings-navbar-title">
            <Settings size={16} />
            <span>Preferences</span>
          </div>
        </div>
      </div>

      {feedback.type !== 'info' && feedback.message ? (
        <div className={`journey-feedback journey-feedback--${feedback.type}`} role="status">
          {feedback.message}
        </div>
      ) : null}

      <section className="wallet-settings-section wallet-settings-section--overview" aria-label="Preferences">
        <div className="wallet-settings-shell">
          <div className="wallet-settings-stage">
            <div className="wallet-settings-panel wallet-settings-panel--current">
              <div className="wallet-settings-scroll">
                {loading ? (
                  <div className="wallet-settings-loading">
                    <Loader2 size={20} className="animate-spin" aria-hidden="true" />
                    <span>Loading preferences...</span>
                  </div>
                ) : (
                  renderPreferenceGroups()
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
