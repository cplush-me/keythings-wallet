import React from 'react';
import {
  Settings,
  Sun,
  Moon,
  ChevronLeft,
  Loader2,
} from 'lucide-react';

import { DEFAULT_WALLET_SETTINGS, getWalletSettings, saveWalletSettings, type WalletSettings, type WalletTheme } from '~/lib/settings';
import { secureLogger } from '~/lib/secure-logger';
import { Button } from '~/components/ui';
import './settings.css';

type PreferencesProps = {
  onClose: () => void;
};

type FeedbackState =
  | { type: 'info'; message: '' }
  | { type: 'success' | 'error'; message: string };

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

  const applyThemePreference = React.useCallback((theme: WalletTheme) => {
    const resolved: WalletTheme = theme === 'light' || theme === 'midnight' || theme === 'dawn' ? theme : 'dark';
    const container = document.getElementById('root');
    if (!container) {
      return;
    }
    container.classList.add('keeta-theme');
    container.dataset.theme = resolved;
  }, []);

  // Load settings on mount
  React.useEffect(() => {
    const loadSettings = async () => {
      try {
        const loaded = await getWalletSettings();
        setSettings(loaded);
      } catch (error) {
        secureLogger.warn('Failed to load wallet settings:', error);
        showFeedback('error', 'Could not load preferences.');
      } finally {
        setLoading(false);
      }
    };

    void loadSettings();
  }, [showFeedback]);

  React.useEffect(() => {
    applyThemePreference(settings.theme);
  }, [applyThemePreference, settings.theme]);

  const handleThemeSelect = (value: WalletTheme) => {
    (async () => {
      try {
        const updated = await saveWalletSettings({
          theme: value,
        });
        setSettings(updated);
        applyThemePreference(updated.theme);
        const label =
          value === 'midnight'
            ? 'Midnight Neon'
            : value === 'dawn'
              ? 'Solarized Dawn'
              : value === 'light'
                ? 'Light'
                : 'Dark';
        showFeedback('success', `Theme set to ${label}.`);
      } catch (error) {
        secureLogger.warn('Failed to update theme preference:', error);
        showFeedback('error', 'Could not update theme preference.');
      }
    })();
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
            <div className="settings-toggle settings-toggle--select">
              <div className="settings-toggle-text">
                <p>Choose a theme for the wallet UI.</p>
              </div>
              <select
                className="glass-input"
                aria-label="Select wallet theme"
                value={settings.theme}
                onChange={(event) => handleThemeSelect(event.target.value as WalletTheme)}
              >
                <option value="dark">Dark</option>
                <option value="light">Light</option>
                <option value="midnight">Midnight Neon</option>
                <option value="dawn">Solarized Dawn</option>
              </select>
            </div>
          </div>

      <div className="wallet-settings-item">
        <header>
          <Sun size={16} />
          <h3>Appearance</h3>
        </header>
        <div className="settings-toggle-text">
          <p>Additional appearance settings coming soon.</p>
        </div>
      </div>

      <div className="wallet-settings-item">
        <header>
          <Moon size={16} />
          <h3>Behavior</h3>
        </header>
        <div className="settings-toggle-text">
          <p>Behavioral preferences coming soon.</p>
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
                    <span>Loading preferences…</span>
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
