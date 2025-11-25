import React from 'react';
import { ArrowLeft, Globe2, Loader2, PlugZap } from 'lucide-react';
import { Button } from '~/components/ui';
import './components/contacts-row.css';
import { useMountedRef } from '~/lib/use-mounted-ref';
import { RuntimeMessagingUnavailableError, sendRuntimeMessage } from '~/lib/runtime-messaging';
import type { ConnectedDappInfo } from '~/types/connected-dapp';
import { secureLogger } from '~/lib/secure-logger';

const extractHost = (origin: string): string => {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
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

type ConnectedDappsProps = {
  onBack: () => void;
};

type ConnectedOriginsResponse =
  | { type: 'keeta:connected-origins'; origins: ConnectedDappInfo[] }
  | { type: 'keeta:error'; error: { message?: string } }
  | undefined;

type DisconnectOriginResponse =
  | { type: 'keeta:origin-disconnected'; origin: string }
  | { type: 'keeta:error'; error: { message?: string } }
  | undefined;

const ConnectedDapps: React.FC<ConnectedDappsProps> = ({ onBack }) => {
  const [loading, setLoading] = React.useState(true);
  const [dapps, setDapps] = React.useState<ConnectedDappInfo[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [disconnectingOrigin, setDisconnectingOrigin] = React.useState<string | null>(null);
  const mountedRef = useMountedRef();
  const requestSequenceRef = React.useRef(0);

  const loadConnectedDapps = React.useCallback(async () => {
    const requestId = requestSequenceRef.current + 1;
    requestSequenceRef.current = requestId;

    const applyIfActive = (action: () => void) => {
      if (mountedRef.current && requestSequenceRef.current === requestId) {
        action();
      }
    };

    if (!mountedRef.current) {
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const response = await sendRuntimeMessage<ConnectedOriginsResponse>({
        type: 'keeta:listConnectedOrigins',
      });

      if (response?.type === 'keeta:connected-origins') {
        applyIfActive(() => {
          setDapps(response.origins);
        });
      } else if (response?.type === 'keeta:error') {
        applyIfActive(() => {
          setError(response.error?.message ?? 'Unable to load connected dapps.');
          setDapps([]);
        });
      } else {
        applyIfActive(() => {
          setDapps([]);
        });
      }
    } catch (err) {
      if (err instanceof RuntimeMessagingUnavailableError) {
        applyIfActive(() => {
          setDapps([]);
          setError('Unable to communicate with extension runtime.');
        });
        return;
      }
      secureLogger.warn('Failed to load connected dapps', err);
      applyIfActive(() => {
        setError('Unable to load connected dapps.');
        setDapps([]);
      });
    } finally {
      applyIfActive(() => {
        setLoading(false);
      });
    }
  }, [mountedRef]);

  React.useEffect(() => {
    void loadConnectedDapps();
  }, [loadConnectedDapps]);

  const handleDisconnect = React.useCallback(
    async (origin: string) => {
      if (!origin || disconnectingOrigin) {
        return;
      }

      if (mountedRef.current) {
        setDisconnectingOrigin(origin);
        setError(null);
      }

      try {
        const response = await sendRuntimeMessage<DisconnectOriginResponse>({
          type: 'keeta:disconnectOrigin',
          origin,
        });

        if (response?.type === 'keeta:error') {
          if (mountedRef.current) {
            setError(response.error?.message ?? 'Failed to disconnect dapp.');
          }
        }

        await loadConnectedDapps();
      } catch (err) {
        if (err instanceof RuntimeMessagingUnavailableError) {
          if (mountedRef.current) {
            setError('Extension runtime is unavailable.');
          }
          return;
        }
        secureLogger.warn('Failed to disconnect origin', err);
        if (mountedRef.current) {
          setError('Failed to disconnect dapp.');
        }
      } finally {
        if (mountedRef.current) {
          setDisconnectingOrigin((current) => (current === origin ? null : current));
        }
      }
    },
    [disconnectingOrigin, loadConnectedDapps, mountedRef],
  );

  return (
    <div className="connected-dapps-page contacts-page">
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
            <Globe2 size={16} />
            <span>Connected dapps</span>
          </div>
        </div>
      </div>

      <div className="unified-page-header">
        <h1>Connected dapps</h1>
        <p>
          Review the websites that you connected your wallet.
        </p>
      </div>

      <div className="contacts-content connected-dapps-content">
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
                    <div className="contacts-row-avatar connected-dapps-avatar" aria-hidden="true">
                      <Globe2 size={18} />
                    </div>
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
                      <Button
                        type="button"
                        className="contacts-row-btn contacts-row-btn--danger"
                        onClick={() => handleDisconnect(entry.origin)}
                        disabled={disconnectingOrigin === entry.origin}
                        variant="danger"
                        size="compact"
                      >
                        {disconnectingOrigin === entry.origin ? (
                          <Loader2 size={16} className="animate-spin" />
                        ) : (
                          <PlugZap size={16} />
                        )}
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ConnectedDapps;
