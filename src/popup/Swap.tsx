import React, { useEffect, useMemo, useState, useRef } from 'react';
import { ArrowLeft, ArrowUpDown, ChevronDown, UserRoundPlus, Plus } from 'lucide-react';
import { Button, Input } from '~/components/ui';
import ActionButton from './components/ActionButton';
import { secureLogger } from '~/lib/secure-logger';
import {
  formatTokenAmount,
  formatTokenAmountWithCommas,
  createFallbackTokenIcon,
  getBaseTokenIcon,
  getTokenIconDataUrl,
  getTokenIconFromMetadata
} from '~/lib/keeta-amount-utils';
import type { TokenRow } from '~/types/token';
import { useFocusTrap } from '~/lib/use-focus-trap';

const sanitizeAmount = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed) {
    return '';
  }

  const normalized = trimmed.replace(/,/g, '.').replace(/[^0-9.]/g, '');
  if (!normalized) {
    return '';
  }

  const [whole, ...rest] = normalized.split('.');
  const combinedFractional = rest.join('');
  const safeWhole = (whole || '0').replace(/^0+(?=\d)/, '') || '0';
  if (combinedFractional.length === 0) {
    return safeWhole;
  }

  const safeFractional = combinedFractional.slice(0, 9);
  return `${safeWhole}.${safeFractional}`.replace(/\.$/, '');
};

const _formatTokenLabel = (token: TokenRow): string => {
  if (token.ticker && token.name) {
    return `${token.ticker} · ${token.name}`;
  }
  if (token.ticker) {
    return token.ticker;
  }
  if (token.name) {
    return token.name;
  }
  return token.token.length > 16 ? `${token.token.slice(0, 10)}…${token.token.slice(-4)}` : token.token;
};

type SwapProps = {
  onBack: () => void;
  tokens: TokenRow[];
  baseTokenAddress?: string;
};

export default function Swap({ onBack, tokens, baseTokenAddress }: SwapProps) {
  const [fromToken, setFromToken] = useState<string>('');
  const [toToken, setToToken] = useState<string>('');
  const [amount, setAmount] = useState('');

  // Resolver state
  const [resolverAddress, setResolverAddress] = useState('');
  const [isResolverMenuOpen, setResolverMenuOpen] = useState(false);
  const resolverMenuRef = useRef<HTMLDivElement | null>(null);

  // Token selector modal state
  const [isTokenMenuOpen, setTokenMenuOpen] = useState(false);
  const [activeTokenSelector, setActiveTokenSelector] = useState<'from' | 'to' | null>(null);
  const tokenMenuRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(tokenMenuRef, isTokenMenuOpen, 'swap.token-menu');
  useFocusTrap(resolverMenuRef, isResolverMenuOpen, 'swap.resolver-menu');

  const sortedTokens = useMemo(() => {
    return [...tokens].sort((a, b) => {
      const tickerA = a.ticker ?? '';
      const tickerB = b.ticker ?? '';
      if (tickerA && tickerB) {
        const byTicker = tickerA.localeCompare(tickerB);
        if (byTicker !== 0) {
          return byTicker;
        }
      }
      const nameA = a.name ?? '';
      const nameB = b.name ?? '';
      return nameA.localeCompare(nameB);
    });
  }, [tokens]);

  useEffect(() => {
    if (sortedTokens.length === 0) {
      return;
    }

    setFromToken((previous) => {
      if (previous) {
        return previous;
      }
      const preferred = baseTokenAddress
        ? sortedTokens.find((token) => token.token === baseTokenAddress)
        : undefined;
      return (preferred ?? sortedTokens[0]).token;
    });

    setToToken((previous) => {
      if (previous) {
        return previous;
      }
      const fallback = sortedTokens.find((token) => {
        if (baseTokenAddress && token.token === baseTokenAddress) {
          return false;
        }
        return true;
      });
      if (fallback) {
        return fallback.token;
      }
      return sortedTokens[0].token;
    });
  }, [baseTokenAddress, sortedTokens]);

  const handleAmountChange: React.ChangeEventHandler<HTMLInputElement> = (event) => {
    const sanitized = sanitizeAmount(event.target.value);
    setAmount(sanitized);
  };

  const fromTokenRow = useMemo(
    () => sortedTokens.find((token) => token.token === fromToken) ?? null,
    [sortedTokens, fromToken],
  );

  const toTokenRow = useMemo(
    () => sortedTokens.find((token) => token.token === toToken) ?? null,
    [sortedTokens, toToken],
  );

  const fromBalanceDisplay = useMemo(() => {
    if (!fromTokenRow) {
      return '0';
    }
    const decimals = fromTokenRow.decimals ?? 0;
    const fieldType = fromTokenRow.fieldType ?? 'decimals';
    return formatTokenAmountWithCommas(fromTokenRow.amount, decimals, fieldType);
  }, [fromTokenRow]);

  const toBalanceDisplay = useMemo(() => {
    if (!toTokenRow) {
      return '0';
    }
    const decimals = toTokenRow.decimals ?? 0;
    const fieldType = toTokenRow.fieldType ?? 'decimals';
    return formatTokenAmountWithCommas(toTokenRow.amount, decimals, fieldType);
  }, [toTokenRow]);

  const handleUseHalf = () => {
    if (!fromTokenRow) {
      return;
    }
    const decimals = fromTokenRow.decimals ?? 0;
    const fieldType = fromTokenRow.fieldType ?? 'decimals';
    const halfAmount = fromTokenRow.amount / 2n;
    const display = formatTokenAmount(halfAmount, decimals, fieldType);
    setAmount(display);
  };

  const handleUseMax = () => {
    if (!fromTokenRow) {
      return;
    }
    const decimals = fromTokenRow.decimals ?? 0;
    const fieldType = fromTokenRow.fieldType ?? 'decimals';
    const display = formatTokenAmount(fromTokenRow.amount, decimals, fieldType);
    setAmount(display);
  };

  const handleSwapDirection = () => {
    if (!fromToken && !toToken) {
      return;
    }
    setFromToken(toToken);
    setToToken(fromToken);
  };

  const hasValidForm = useMemo(() => {
    if (!fromToken || !toToken || fromToken === toToken) {
      return false;
    }
    const trimmed = amount.trim();
    if (!trimmed) {
      return false;
    }
    const value = Number(trimmed);
    return Number.isFinite(value) && value > 0;
  }, [amount, fromToken, toToken]);

  const formId = 'swap-form';

  const handleSubmit: React.FormEventHandler<HTMLFormElement> = (event) => {
    event.preventDefault();
    if (!hasValidForm) {
      return;
    }

    secureLogger.debug('Swap form submitted', {
      fromToken,
      toToken,
      amount,
      resolverAddress,
    });
  };

  const renderTokenIcon = (token: TokenRow) => {
    const tokenIcon = token.metadata ? getTokenIconFromMetadata(token.metadata) : null;
    const icon = tokenIcon || (token.ticker === 'KTA' ? getBaseTokenIcon() : null);
    const fallbackIcon = !icon ? createFallbackTokenIcon(token.ticker || 'T') : null;
    const src = icon ? getTokenIconDataUrl(icon) : fallbackIcon ? getTokenIconDataUrl(fallbackIcon) : null;
    const fallbackLabel = token.ticker?.slice(0, 2).toUpperCase() || 'T';

    if (src) {
      return <img src={src} alt={`${token.ticker || 'Token'} icon`} className="swap-token-icon-img" style={{ width: '100%', height: '100%', borderRadius: '50%' }} />;
    }

    return (
      <div className="send-token-fallback" aria-hidden="true" style={{ width: '100%', height: '100%', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#48484A', fontSize: '10px', color: '#fff' }}>
        {fallbackLabel}
      </div>
    );
  };

  const openTokenMenu = (selector: 'from' | 'to') => {
    setActiveTokenSelector(selector);
    setTokenMenuOpen(true);
  };

  const closeTokenMenu = () => {
    setTokenMenuOpen(false);
    setActiveTokenSelector(null);
  };

  const handleSelectToken = (token: TokenRow) => {
    if (activeTokenSelector === 'from') {
      setFromToken(token.token);
      // If same token selected for both, swap them or clear the other?
      // Let's just allow it for now, validation handles the error "fromToken === toToken"
      if (token.token === toToken) {
        // Optional: Auto-switch or clear to avoid error state
      }
    } else if (activeTokenSelector === 'to') {
      setToToken(token.token);
    }
    closeTokenMenu();
  };

  const toggleResolverMenu = () => {
    setResolverMenuOpen(!isResolverMenuOpen);
  };

  return (
    <div className="contacts-page token-form-page">
      <div className="contacts-navbar">
        <div className="contacts-navbar-left">
          <Button type="button" className="back-chip" onClick={onBack} variant="ghost" size="compact">
            <ArrowLeft size={14} />
            <span>Back</span>
          </Button>
        </div>
        <div className="contacts-navbar-center" />
        <div className="contacts-navbar-right">
          <div className="contacts-navbar-title">
            <ArrowUpDown size={16} />
            <span>Swap</span>
          </div>
        </div>
      </div>

      <div className="contacts-content tip-content">
        <div className="token-form-layout">
          <div className="unified-page-header token-form-header">
            <h1>Swap tokens</h1>
            <p>Exchange one token for another.</p>
          </div>

          <div className="token-form-body">
            <form
              id={formId}
              className="token-form"
              onSubmit={handleSubmit}
            >
              <div className="swap-module-container">

                {/* You Pay Card */}
                <div className="swap-card swap-card--pay">
                  <div className="swap-card-header">
                    <span className="swap-label" style={{ marginTop: '6px' }}>You Pay</span>
                    <div className="swap-header-right">
                      <span className="swap-balance" style={{ fontSize: '12px' }}>
                        Balance: {fromBalanceDisplay}
                      </span>
                      <Button
                        type="button"
                        className="swap-token-pill"
                        onClick={() => openTokenMenu('from')}
                        variant="surface"
                        size="compact"
                      >
                        <div className="swap-token-icon">
                          {fromTokenRow ? renderTokenIcon(fromTokenRow) : null}
                        </div>
                        <span className="swap-token-symbol">{fromTokenRow?.ticker || 'Select'}</span>
                        <ChevronDown size={16} color="#8E8E93" />
                      </Button>
                    </div>
                  </div>

                  <div className="swap-input-row">
                    <Input
                      className="swap-amount-input"
                      type="text"
                      inputMode="decimal"
                      pattern="[0-9]*[.,]?[0-9]*"
                      placeholder="0"
                      value={amount}
                      onChange={handleAmountChange}
                    />
                  </div>

                  <div className="swap-footer-row">
                    <div className="swap-percentage-controls">
                      <Button type="button" className="swap-percent-btn" onClick={handleUseHalf} variant="surface" size="compact">50%</Button>
                      <Button type="button" className="swap-percent-btn" onClick={handleUseMax} variant="surface" size="compact">Max</Button>
                    </div>
                  </div>
                </div>

                {/* Swap Direction Button */}
                <div className="swap-direction-wrapper">
                  <Button
                    type="button"
                    className="swap-direction-btn"
                    onClick={handleSwapDirection}
                    aria-label="Swap direction"
                    variant="surface"
                    size="compact"
                  >
                    <ArrowUpDown size={20} />
                  </Button>
                </div>

                {/* You Receive Card */}
                <div className="swap-card swap-card--receive">
                  <div className="swap-card-header">
                    <span className="swap-label" style={{ marginTop: '6px' }}>You Receive</span>
                    <div className="swap-header-right">
                      <span className="swap-balance" style={{ fontSize: '12px' }}>
                        Balance: {toBalanceDisplay}
                      </span>
                      <Button
                        type="button"
                        className="swap-token-pill"
                        onClick={() => openTokenMenu('to')}
                        variant="surface"
                        size="compact"
                      >
                        <div className="swap-token-icon">
                          {toTokenRow ? renderTokenIcon(toTokenRow) : null}
                        </div>
                        <span className="swap-token-symbol">{toTokenRow?.ticker || 'Select'}</span>
                        <ChevronDown size={16} color="#8E8E93" />
                      </Button>
                    </div>
                  </div>

                  <div className="swap-input-row">
                    <span className="swap-amount-display">0</span>
                  </div>

                  <div className="swap-footer-row">
                  </div>
                </div>
              </div>

              {/* Resolver Selector */}
              <div className="token-field-section" style={{ marginTop: '16px' }}>
                <div className="send-section-header">
                  <h3 className="send-section-title">Resolver</h3>
                  <Button type="button" className="send-contacts-button" onClick={toggleResolverMenu} variant="surface" size="compact">
                    <UserRoundPlus size={16} />
                    <span>Resolvers</span>
                    <ChevronDown size={14} />
                  </Button>
                </div>
                <div className="send-input-wrapper">
                  <Input
                    type="text"
                    className="send-input"
                    placeholder="Enter resolver address"
                    value={resolverAddress}
                    onChange={(e) => setResolverAddress(e.target.value)}
                  />
                </div>
              </div>
            </form>
          </div>

          <div className="pinned-actions token-form-actions">
            <ActionButton
              type="submit"
              form={formId}
              label="Review swap"
              icon={<ArrowUpDown size={18} />}
              variant="primary"
              fullWidth
              disabled={!hasValidForm}
            />
          </div>
        </div>
      </div>

      {/* Token Menu Modal */}
      {isTokenMenuOpen && (
        <div className="send-token-menu-backdrop" onClick={closeTokenMenu}>
          <div
            className="send-token-menu"
            role="dialog"
            aria-labelledby="token-menu-title"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            ref={tokenMenuRef}
          >
            <div className="send-token-menu-header">
              <h3 id="token-menu-title" className="send-token-menu-title">Select Token</h3>
              <Button
                type="button"
                className="send-token-menu-close"
                onClick={closeTokenMenu}
                aria-label="Close token menu"
                variant="ghost"
                size="compact"
              >
                <ArrowLeft size={16} />
              </Button>
            </div>
            <div className="send-token-menu-content">
              <div className="send-token-menu-list">
                <ul role="listbox" aria-label="Available tokens">
                  {sortedTokens.map((token) => (
                    <li key={token.token} role="option" tabIndex={0} onClick={() => handleSelectToken(token)}>
                      <div className="send-token-option-icon" style={{ width: 32, height: 32 }}>{renderTokenIcon(token)}</div>
                      <div className="send-token-option-meta">
                        <span className="send-token-option-name">{token.name || 'Unknown token'}</span>
                        <span className="send-token-option-symbol">{token.ticker || '—'}</span>
                      </div>
                      <div className="send-token-option-amount">
                        {formatTokenAmountWithCommas(token.amount ?? 0n, token.decimals, token.fieldType)}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Resolver Menu Modal */}
      {isResolverMenuOpen && (
        <div className="send-contacts-menu-backdrop" onClick={toggleResolverMenu}>
          <div
            className="send-contacts-menu"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            ref={resolverMenuRef}
          >
            <div className="send-contacts-menu-header">
              <h3 className="send-contacts-menu-title">Select Resolver</h3>
              <Button type="button" className="send-contacts-menu-close" onClick={toggleResolverMenu} aria-label="Close resolver menu" variant="ghost" size="compact">
                <ArrowLeft size={16} />
              </Button>
            </div>
            <div className="send-contacts-menu-content">
              <ul className="send-contacts-menu-list">
                {/* Add Resolver Row */}
                <li>
                  <Button
                    type="button"
                    className="send-contacts-menu-item send-contacts-menu-item--add"
                    onClick={() => {
                      // Handle add resolver navigation or logic here
                      secureLogger.debug('Navigate to add resolver');
                      toggleResolverMenu();
                    }}
                    variant="surface"
                  >
                    <div className="send-contacts-menu-avatar">
                      <Plus size={16} />
                    </div>
                    <div className="send-contacts-menu-info">
                      <span className="send-contacts-menu-name">Add a new resolver</span>
                    </div>
                  </Button>
                </li>
                {/* Mock existing resolvers for now */}
                {/*
                  <li>
                    <Button type="button" className="send-contacts-menu-item">
                       ...
                    </Button>
                  </li>
                  */}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
