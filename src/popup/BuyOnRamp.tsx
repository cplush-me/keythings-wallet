import React from 'react';
import { CreditCard, ShieldCheck, ChevronLeft } from 'lucide-react';
import { Button } from '~/components/ui';

type BuyOnRampProps = {
  onBack: () => void;
};

export default function BuyOnRamp({ onBack }: BuyOnRampProps) {
  return (
    <div className="wallet-settings">
      <div className="wallet-settings-navbar">
        <div className="wallet-settings-navbar-left">
          <Button type="button" className="back-chip" onClick={onBack} variant="ghost" size="compact">
            <ChevronLeft size={14} />
            <span>Back</span>
          </Button>
        </div>
        <div className="wallet-settings-navbar-center" />
        <div className="wallet-settings-navbar-right">
          <div className="wallet-settings-navbar-title">
            <CreditCard size={16} />
            <span>Buy crypto</span>
          </div>
        </div>
      </div>

      <section className="wallet-settings-section wallet-settings-section--overview" aria-label="Fiat on-ramp">
        <div className="wallet-settings-shell">
          <div className="wallet-settings-stage">
            <div className="wallet-settings-panel wallet-settings-panel--current">
              <div className="wallet-settings-scroll">
                <div className="wallet-settings-groups">
                  <div className="wallet-settings-item">
                    <header>
                      <CreditCard size={16} />
                      <h3>Fiat on-ramp</h3>
                    </header>
                    <div className="settings-toggle-text">
                      <p>Buy KTA with your card or bank transfer. A full on-ramp flow is coming soon.</p>
                    </div>
                    <div className="settings-actions">
                      <Button type="button" variant="surface" size="compact" disabled>
                        <ShieldCheck size={16} />
                        <span>On-ramp coming soon</span>
                      </Button>
                    </div>
                    <p className="settings-toggle-text" style={{ marginTop: 8 }}>
                      We are integrating a regulated provider to help you purchase crypto securely. Check back for live availability.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
