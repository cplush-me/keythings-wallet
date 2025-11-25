import React from 'react';
import { ArrowLeft, Check, Globe2, Loader2, Search, FileText, ExternalLink } from 'lucide-react';
import { Button, Input } from '~/components/ui';

type CertificatesProps = {
  onBack: () => void;
};

type CertificatesStep = 'list' | 'region' | 'provider' | 'connected';

type Region = {
  code: string;
  name: string;
  flag: string;
};

type Provider = {
  id: string;
  name: string;
  fee: string;
  networkLabel: string;
  externalUrl: string;
};

const REGIONS: Region[] = [
  { code: 'AU', name: 'Australia', flag: '🇦🇺' },
  { code: 'BE', name: 'Belgium', flag: '🇧🇪' },
  { code: 'CA', name: 'Canada', flag: '🇨🇦' },
  { code: 'FR', name: 'France', flag: '🇫🇷' },
  { code: 'DE', name: 'Germany', flag: '🇩🇪' },
  { code: 'IT', name: 'Italy', flag: '🇮🇹' },
  { code: 'NL', name: 'Netherlands', flag: '🇳🇱' },
  { code: 'ES', name: 'Spain', flag: '🇪🇸' },
  { code: 'GB', name: 'United Kingdom', flag: '🇬🇧' },
  { code: 'US', name: 'United States', flag: '🇺🇸' },
];

const PROVIDERS_BY_REGION: Record<string, Provider[]> = {
  default: [
    {
      id: 'onefootprint-test',
      name: 'OneFootprint Test CA',
      fee: '0.000044000 KTA',
      networkLabel: 'KEETA_AAB...7J7QTXA',
      externalUrl: 'https://onefootprint.test',
    },
  ],
};

const Certificates: React.FC<CertificatesProps> = ({ onBack }) => {
  const [step, setStep] = React.useState<CertificatesStep>('list');
  const [selectedRegion, setSelectedRegion] = React.useState<Region | null>(null);
  const [selectedProvider, setSelectedProvider] = React.useState<Provider | null>(null);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [connecting, setConnecting] = React.useState(false);

  const handleStartAddCertificate = () => {
    setStep('region');
    setSelectedRegion(null);
    setSelectedProvider(null);
    setSearchQuery('');
    setConnecting(false);
  };

  const handleRegionSelect = (region: Region) => {
    setSelectedRegion(region);
    setStep('provider');
    setSelectedProvider(null);
    setConnecting(false);
  };

  const handleProviderSelect = (provider: Provider) => {
    setSelectedProvider(provider);
    setConnecting(true);
    window.setTimeout(() => {
      setConnecting(false);
      setStep('connected');
    }, 700);
  };

  const handleConnectedContinue = () => {
    if (selectedProvider?.externalUrl) {
      try {
        window.open(selectedProvider.externalUrl, '_blank', 'noopener,noreferrer');
      } catch {
        // ignore open failures
      }
    }
  };

  const filteredRegions = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return REGIONS;
    return REGIONS.filter((region) =>
      region.name.toLowerCase().includes(query) || region.code.toLowerCase().includes(query),
    );
  }, [searchQuery]);

  const providersForRegion: Provider[] = React.useMemo(() => {
    if (!selectedRegion) return PROVIDERS_BY_REGION.default;
    return PROVIDERS_BY_REGION[selectedRegion.code] ?? PROVIDERS_BY_REGION.default;
  }, [selectedRegion]);

  const handleClose = () => {
    setStep('list');
    setSelectedRegion(null);
    setSelectedProvider(null);
    setSearchQuery('');
    setConnecting(false);
  };

  return (
    <div className="contacts-page">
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
            <FileText size={16} />
            <span>Certificates</span>
          </div>
        </div>
      </div>

      <div className="unified-page-header">
        <h1>Certificates</h1>
        <p>Manage identity certificates connected to your Keeta account.</p>
      </div>

      <div className="contacts-content">
        {step === 'list' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '40px 16px',
              textAlign: 'center',
              gap: 12,
            }}
          >
            <h2 style={{ fontSize: '16px', fontWeight: 600 }}>No Certificates Yet</h2>
            <p style={{ fontSize: '13px', color: 'var(--muted)' }}>
              Add your first certificate to your account in seconds
            </p>
            <Button type="button" variant="primary" onClick={handleStartAddCertificate}>
              Add Certificate
            </Button>
          </div>
        )}

        {step === 'region' && (
          <div className="contacts-content" style={{ paddingTop: 0 }}>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                padding: '16px 12px',
              }}
            >
              <h2 style={{ fontSize: '16px', fontWeight: 600, textAlign: 'center' }}>Pick a Region</h2>
              <div style={{ position: 'relative' }}>
                <Input
                  type="text"
                  placeholder="Search Country..."
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  style={{ paddingLeft: 32 }}
                />
                <Search
                  size={16}
                  style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.6 }}
                />
              </div>
              <div
                style={{
                  marginTop: 8,
                  borderRadius: 8,
                  overflow: 'hidden',
                  maxHeight: 320,
                  overflowY: 'auto',
                }}
              >
                {filteredRegions.map((region) => (
                  <button
                    key={region.code}
                    type="button"
                    onClick={() => handleRegionSelect(region)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      width: '100%',
                      padding: '10px 12px',
                      border: 'none',
                      background: 'var(--surface-weak)',
                      borderBottom: '1px solid var(--border-weak)',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontSize: '18px' }}>{region.flag}</span>
                      <span style={{ fontSize: '14px' }}>{region.name}</span>
                    </div>
                    <Globe2 size={16} style={{ opacity: 0.5 }} />
                  </button>
                ))}
              </div>
              <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-start' }}>
                <Button type="button" variant="surface" size="compact" onClick={handleClose}>
                  Close
                </Button>
              </div>
            </div>
          </div>
        )}

        {step === 'provider' && (
          <div className="contacts-content" style={{ paddingTop: 0 }}>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 16,
                padding: '16px 12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Button
                  type="button"
                  className="back-chip"
                  onClick={() => setStep('region')}
                  variant="ghost"
                  size="compact"
                >
                  <ArrowLeft size={14} />
                  <span>Back</span>
                </Button>
                <h2 style={{ fontSize: '16px', fontWeight: 600 }}>Select a Provider</h2>
              </div>

              <div
                style={{
                  borderRadius: 8,
                  overflow: 'hidden',
                  border: '1px solid var(--border-weak)',
                }}
              >
                {providersForRegion.map((provider) => (
                  <button
                    key={provider.id}
                    type="button"
                    onClick={() => handleProviderSelect(provider)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '12px 14px',
                      border: 'none',
                      background: 'var(--surface)',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <div style={{ fontSize: '14px', fontWeight: 600 }}>{provider.name}</div>
                        <div style={{ marginTop: 4, fontSize: '12px', color: 'var(--muted)' }}>
                          Fee: {provider.fee}
                        </div>
                      </div>
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          padding: '2px 6px',
                          borderRadius: 999,
                          background: 'var(--surface-weak)',
                          fontSize: '11px',
                        }}
                      >
                        {provider.networkLabel}
                      </div>
                    </div>
                  </button>
                ))}
              </div>

              <div
                style={{
                  marginTop: 8,
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: '1px dashed var(--border-weak)',
                  fontSize: '12px',
                  color: 'var(--muted)',
                }}
              >
                Looking to issue identity certificates on Keeta Network? Get in touch and reach out to
                {' '}
                <a href="mailto:partnerships@keeta.org">partnerships@keeta.org</a>.
              </div>

              <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-start' }}>
                <Button type="button" variant="surface" size="compact" onClick={handleClose}>
                  Close
                </Button>
              </div>
            </div>
          </div>
        )}

        {step === 'connected' && (
          <div className="contacts-content" style={{ paddingTop: 0 }}>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '40px 16px',
                textAlign: 'center',
                gap: 16,
              }}
            >
              <h2 style={{ fontSize: '16px', fontWeight: 600 }}>
                {selectedProvider?.name ?? 'Certificate Provider'}
              </h2>
              {connecting ? (
                <Loader2 size={32} className="animate-spin" />
              ) : (
                <div
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: '50%',
                    background: '#22c55e1a',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Check size={28} color="#22c55e" />
                </div>
              )}
              <div>
                <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: 4 }}>Connected to Provider</div>
                <p style={{ fontSize: '13px', color: 'var(--muted)' }}>
                  Well take you to the provider in a new tab to finish your certificate.
                </p>
              </div>
              <Button type="button" variant="primary" onClick={handleConnectedContinue}>
                <ExternalLink size={16} style={{ marginRight: 6 }} />
                Continue
              </Button>
              <div style={{ marginTop: 16 }}>
                <Button type="button" variant="surface" size="compact" onClick={handleClose}>
                  Close
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default Certificates;
