import React, { useState, useEffect } from 'react';
import { Wifi, WifiOff, RefreshCw } from 'lucide-react';
import { Banner, Button } from '~/components/ui';
import { cn } from '~/lib/utils';
import { NetworkErrorHandler, NetworkStatusChecker } from '~/lib/network-error-handler';

interface NetworkStatusBannerProps {
  className?: string;
}

export default function NetworkStatusBanner({ className = '' }: NetworkStatusBannerProps) {
  const [isOnline, setIsOnline] = useState(NetworkStatusChecker.isNetworkOnline());
  const [showBanner, setShowBanner] = useState(false);
  const [lastError, setLastError] = useState<unknown>(null);

  useEffect(() => {
    // Initialize network status checker
    NetworkStatusChecker.init();
    
    // Listen for network status changes
    const removeListener = NetworkStatusChecker.addListener((online) => {
      setIsOnline(online);
      if (online) {
        setShowBanner(false);
        setLastError(null);
        return;
      }

      setShowBanner(true);
    });

    // Listen for unhandled network errors
    const handleError = (event: ErrorEvent) => {
      const errorInfo = NetworkErrorHandler.analyzeError(event.error);
      if (errorInfo.isNetworkError) {
        setLastError(event.error);
        setShowBanner(true);
      }
    };

    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const errorInfo = NetworkErrorHandler.analyzeError(event.reason);
      if (errorInfo.isNetworkError) {
        setLastError(event.reason);
        setShowBanner(true);
      }
    };

    window.addEventListener('error', handleError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);

    return () => {
      removeListener();
      window.removeEventListener('error', handleError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    };
  }, []);

  const handleRetry = () => {
    const online = NetworkStatusChecker.isNetworkOnline();
    setIsOnline(online);
    setShowBanner(!online);
    setLastError(null);
  };

  const handleDismiss = () => {
    setShowBanner(false);
  };

  if (!showBanner && isOnline) {
    return null;
  }

  const errorInfo = lastError ? NetworkErrorHandler.analyzeError(lastError) : null;
  const lastErrorMessage = (() => {
    if (lastError instanceof Error) {
      return lastError.message;
    }
    if (typeof lastError === 'string') {
      return lastError;
    }
    if (lastError && typeof lastError === 'object' && 'message' in lastError) {
      return String((lastError as { message?: unknown }).message ?? '');
    }
    if (lastError == null) {
      return '';
    }
    return String(lastError);
  })();
  const isAPIError = Boolean(
    errorInfo?.isNetworkError && lastErrorMessage && NetworkErrorHandler.isAPIEndpointError(lastErrorMessage)
  );

  return (
    <Banner
      variant={isOnline ? 'warning' : 'danger'}
      className={cn('network-status-banner', className)}
    >
      <div className="network-status-content">
        <div className="network-status-icon">
          {isOnline ? (
            <Wifi size={16} className="text-green-500" />
          ) : (
            <WifiOff size={16} className="text-red-500" />
          )}
        </div>
        
        <div className="network-status-text">
          <div className="network-status-title">
            {isOnline ? 'Network Issues Detected' : 'No Internet Connection'}
          </div>
          <div className="network-status-message">
            {isAPIError 
              ? 'The Keeta test network may be experiencing issues. Please try again later.'
              : isOnline 
                ? 'Unable to connect to Keeta network. Please check your connection.'
                : 'Please check your internet connection and try again.'
            }
          </div>
        </div>
        
        <div className="network-status-actions">
          <Button
            onClick={handleRetry}
            className="network-status-retry-btn"
            title="Retry connection"
            size="compact"
            variant="primary"
          >
            <RefreshCw size={14} />
            Retry
          </Button>
          <Button
            onClick={handleDismiss}
            className="network-status-dismiss-btn"
            title="Dismiss"
            size="compact"
            variant="ghost"
          >
            ×
          </Button>
        </div>
      </div>
    </Banner>
  );
}
