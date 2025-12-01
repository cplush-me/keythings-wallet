import React from 'react';
import {
  Menu,
  Globe2,
  LogOut,
  Lock,
  Plus,
  Settings as SettingsIcon,
  Palette,
  Coins,
  UserRoundPlus,
  Coffee,
  Recycle,
  Check,
  Database,
  HardDrive,
  FileText
} from 'lucide-react';
import { Button } from '~/components/ui';
import { getActiveWalletName } from '~/lib/wallet-info';
import { secureLogger } from '~/lib/secure-logger';


type ProfileProps = {
  onSelectSettings?: () => void;
  onSelectPreferences?: () => void;
  onSelectContacts?: () => void;
  onSelectConnectedDapps?: () => void;
  onSelectCreateToken?: () => void;
  onSelectCreateStorage?: () => void;
  onSelectManageTokens?: () => void;
  onSelectManageStorage?: () => void;
  onSelectCertificates?: () => void;
  onSelectLock?: () => void;
  onSelectBuyCoffee?: () => void;
  onSelectLogout?: () => void;
  onRecoverFromVotingConflict?: () => Promise<void>;
  recoveryLoading?: boolean;
  recoveryCompleted?: boolean;
};

export default function Profile({
  onSelectSettings,
  onSelectPreferences,
  onSelectContacts,
  onSelectConnectedDapps,
  onSelectCreateToken,
  onSelectCreateStorage,
  onSelectManageTokens,
  onSelectManageStorage,
  onSelectCertificates,
  onSelectLock,
  onSelectBuyCoffee,
  onSelectLogout,
  onRecoverFromVotingConflict,
  recoveryLoading = false,
  recoveryCompleted = false
}: ProfileProps) {
  const [walletName, setWalletName] = React.useState('Account 1');
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [isAnimating, setIsAnimating] = React.useState(false);
  const menuRef = React.useRef<HTMLDivElement | null>(null);

  // Load wallet name from storage
  React.useEffect(() => {
    let mounted = true;
    const loadWalletName = async () => {
      try {
        const name = await getActiveWalletName();
        if (mounted) {
          setWalletName(name);
        }
      } catch (error) {
        secureLogger.warn('Failed to load wallet name:', error);
      }
    };

    void loadWalletName();
    return() => {
      mounted = false;
    };
  }, []);

  const handleCloseMenu = React.useCallback(() => {
    if (isAnimating) return; // Prevent spam clicks during animation

    setMenuOpen(false);
  }, [isAnimating]);

  React.useEffect(() => {
    if (!menuOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node) && !isAnimating) {
        handleCloseMenu();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return() => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [menuOpen, isAnimating, handleCloseMenu]);

  const handleToggleMenu = () => {
    if (isAnimating) return; // Prevent spam clicks during animation

    if (menuOpen) {
      handleCloseMenu();
    } else {
      setIsAnimating(true);
      setMenuOpen(true);
      setTimeout(() => setIsAnimating(false), 300);
    }
  };

  const handleSelect = (callback?: () => void) => {
    handleCloseMenu();
    if (callback) {
      callback();
    }
  };

  const handleRecoverySelect = (callback?: () => Promise<void>) => {
    // Don't close the menu for recovery button
    if (callback) {
      callback();
    }
  };


  return(
    <div className="header-left" ref={menuRef}>
      <Button
        type="button"
        variant="ghost"
        className={`account-selector clickable ${menuOpen ? 'account-selector--open' : ''}`}
        onClick={handleToggleMenu}
        title="Account menu"
        aria-haspopup="menu"
      >
        <Menu size={16} className={`account-selector-burger ${menuOpen ? 'open' : ''}`} />
        <div className="account-info">
          <div className="account-name">{walletName}</div>
        </div>
      </Button>

      {menuOpen ? (
        <>
          <div className="account-menu-backdrop" onClick={handleCloseMenu} />
          <div className="account-menu" role="navigation" aria-label="Account menu">
            <div className="account-menu-content" role="menu">
              {/* Group 1: Lock Wallet, Contacts, Connected dapps */}
              <Button
                type="button"
                variant="surface"
                className="account-menu-item hover-accent"
                onClick={() => handleSelect(onSelectLock)}
                role="menuitem"
              >
                <Lock size={16} />
                <span>Lock Wallet</span>
              </Button>
              <Button
                type="button"
                variant="surface"
                className="account-menu-item hover-accent"
                onClick={() => handleSelect(onSelectContacts)}
                role="menuitem"
              >
                <UserRoundPlus size={16} />
                <span>Contacts</span>
              </Button>
              <Button
                type="button"
                variant="surface"
                className="account-menu-item hover-accent"
                onClick={() => handleSelect(onSelectConnectedDapps)}
                role="menuitem"
              >
                <Globe2 size={16} />
                <span>Connected dapps</span>
              </Button>

              {/* Divider between Group 1 and Group 2 */}
              <div className="account-menu-divider" />

              {/* Group 2: Create Token, Manage Tokens, Storage items, Fix Voting Conflict, Send a tip */}
              <Button
                type="button"
                variant="surface"
                className="account-menu-item hover-accent"
                onClick={() => handleSelect(onSelectCreateToken)}
                role="menuitem"
              >
                <Plus size={16} />
                <span>Create Token</span>
              </Button>
              <Button
                type="button"
                variant="surface"
                className="account-menu-item hover-accent"
                onClick={() => handleSelect(onSelectManageTokens)}
                role="menuitem"
              >
                <Coins size={16} />
                <span>Manage Tokens</span>
              </Button>

              {/* Storage menus - unclickable for now */}
              <Button
                type="button"
                variant="surface"
                className="account-menu-item hover-accent"
                onClick={() => handleSelect(onSelectCreateStorage)}
                role="menuitem"
              >
                <Database size={16} />
                <span>Create Storage</span>
              </Button>
              <Button
                type="button"
                variant="surface"
                className="account-menu-item hover-accent"
                onClick={() => handleSelect(onSelectManageStorage)}
                role="menuitem"
              >
                <HardDrive size={16} />
                <span>Manage Storage</span>
              </Button>

              {/* Certificates menu */}
              <Button
                type="button"
                variant="surface"
                className="account-menu-item hover-accent"
                onClick={() => handleSelect(onSelectCertificates)}
                role="menuitem"
              >
                <FileText size={16} />
                <span>Certificates</span>
              </Button>
              {onRecoverFromVotingConflict && (
                <Button
                  type="button"
                  variant="surface"
                  className="account-menu-item account-menu-item--recovery"
                  onClick={() => handleRecoverySelect(onRecoverFromVotingConflict)}
                  role="menuitem"
                  disabled={recoveryLoading}
                >
                  {recoveryCompleted ? (
                    <Check size={16} className="text-green-500" />
                  ) : (
                    <Recycle
                      size={16}
                      className={recoveryLoading ? 'animate-spin' : ''}
                    />
                  )}
                  <span>
                    {recoveryCompleted ? 'Recovery Complete' :
                      recoveryLoading ? 'Recovering...' : 'Fix Voting Conflict'}
                  </span>
                </Button>
              )}
              <Button
                type="button"
                variant="surface"
                className="account-menu-item hover-accent"
                onClick={() => handleSelect(onSelectBuyCoffee)}
                role="menuitem"
              >
                <Coffee size={16} />
                <span>Send a tip</span>
              </Button>

              {/* Divider between Group 2 and Group 3 */}
              <div className="account-menu-divider" />

              {/* Group 3: Wallet Settings, Preferences, Log out */}
              <Button
                type="button"
                variant="surface"
                className="account-menu-item hover-accent"
                onClick={() => handleSelect(onSelectSettings)}
                role="menuitem"
              >
                <SettingsIcon size={16} />
                <span>Wallet Settings</span>
              </Button>
              <Button
                type="button"
                variant="surface"
                className="account-menu-item hover-accent"
                onClick={() => handleSelect(onSelectPreferences)}
                role="menuitem"
              >
                <Palette size={16} />
                <span>Preferences</span>
              </Button>
              <Button
                type="button"
                variant="danger"
                className="account-menu-item account-menu-item--danger"
                onClick={() => handleSelect(onSelectLogout)}
                role="menuitem"
              >
                <LogOut size={16} />
                <span>Log out</span>
              </Button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

