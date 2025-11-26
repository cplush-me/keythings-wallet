import React from 'react';
import {
  ArrowLeft,
  Check,
  Loader2,
  Search,
  FileText,
  ExternalLink,
  ShieldCheck,
  AlertCircle,
  Clock,
  RefreshCw,
  Plus,
  ChevronRight,
} from 'lucide-react';
import { Button, Input, Card } from '~/components/ui';
import { useUserClient } from '~/lib/use-user-client';
import {
  fetchAccountCertificates,
  parseIssuerName,
  parseSubjectInfo,
  formatCertificateValidity,
  isCertificateExpiringSoon,
  type KeetaCertificate,
} from '~/lib/certificate-service';
import { secureLogger } from '~/lib/secure-logger';
import { getFlagSvg, type ISOCountryCode } from '@keetanetwork/currency-info';
import { KYC } from '@keetanetwork/anchor/client';

type CertificatesProps = {
  onBack: () => void;
};

type CertificatesStep = 'list' | 'region' | 'provider' | 'connected';

type Region = {
  code: ISOCountryCode;
  name: string;
};

type Provider = {
  id: string;
  name: string;
  webURL: string;
};

/**
 * Flag component that renders country flag SVG from @keetanetwork/currency-info
 */
const CountryFlag: React.FC<{ code: ISOCountryCode; size?: number }> = ({ code, size = 20 }) => {
  const [svgContent, setSvgContent] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    getFlagSvg(code)
      .then((svg) => {
        if (!cancelled) setSvgContent(svg);
      })
      .catch(() => {
        // Fallback: just show country code
        if (!cancelled) setSvgContent(null);
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  if (!svgContent) {
    // Fallback: show country code badge
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: size,
          height: size * 0.75,
          fontSize: 10,
          fontWeight: 600,
          background: 'var(--surface-strong)',
          borderRadius: 3,
          color: 'var(--foreground)',
        }}
      >
        {code}
      </span>
    );
  }

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size * 0.75,
        borderRadius: 2,
        overflow: 'hidden',
      }}
      dangerouslySetInnerHTML={{ __html: svgContent }}
    />
  );
};

const Certificates: React.FC<CertificatesProps> = ({ onBack }) => {
  const { client } = useUserClient();

  // Certificate state
  const [certificates, setCertificates] = React.useState<KeetaCertificate[]>([]);
  const [loadingCertificates, setLoadingCertificates] = React.useState(true);
  const [certificateError, setCertificateError] = React.useState<string | null>(null);

  // Regions state (fetched from SDK)
  const [regions, setRegions] = React.useState<Region[]>([]);
  const [loadingRegions, setLoadingRegions] = React.useState(false);
  const [regionsError, setRegionsError] = React.useState<string | null>(null);

  // Providers state (fetched from SDK)
  const [providers, setProviders] = React.useState<Provider[]>([]);
  const [loadingProviders, setLoadingProviders] = React.useState(false);
  const [providersError, setProvidersError] = React.useState<string | null>(null);

  // Onboarding flow state
  const [step, setStep] = React.useState<CertificatesStep>('list');
  const [selectedRegion, setSelectedRegion] = React.useState<Region | null>(null);
  const [selectedProvider, setSelectedProvider] = React.useState<Provider | null>(null);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [connecting, setConnecting] = React.useState(false);

  // KYC Client ref
  const kycClientRef = React.useRef<InstanceType<typeof KYC.Client> | null>(null);

  /**
   * Initialize KYC client when user client is available
   */
  React.useEffect(() => {
    if (client && !kycClientRef.current) {
      kycClientRef.current = new KYC.Client(client);
    }
  }, [client]);

  /**
   * Fetch certificates from the SDK on mount and when client changes
   */
  const loadCertificates = React.useCallback(async () => {
    if (!client) {
      setCertificates([]);
      setLoadingCertificates(false);
      return;
    }

    setLoadingCertificates(true);
    setCertificateError(null);

    try {
      const certs = await fetchAccountCertificates(client);
      setCertificates(certs);
    } catch (error) {
      secureLogger.error('[Certificates] Failed to fetch certificates:', error);
      setCertificateError('Failed to load certificates. Please try again.');
    } finally {
      setLoadingCertificates(false);
    }
  }, [client]);

  React.useEffect(() => {
    void loadCertificates();
  }, [loadCertificates]);

  /**
   * Fetch supported countries/regions from the SDK
   */
  const loadRegions = React.useCallback(async () => {
    if (!kycClientRef.current) {
      setRegionsError('Wallet not connected');
      return;
    }

    setLoadingRegions(true);
    setRegionsError(null);

    try {
      const supportedCountries = await kycClientRef.current.getSupportedCountries();
      const regionList: Region[] = supportedCountries.map((country) => ({
        code: country.code as ISOCountryCode,
        name: country.name,
      }));
      // Sort alphabetically by name
      regionList.sort((a, b) => a.name.localeCompare(b.name));
      setRegions(regionList);
    } catch (error) {
      secureLogger.error('[Certificates] Failed to fetch supported countries:', error);
      setRegionsError('Failed to load supported regions.');
    } finally {
      setLoadingRegions(false);
    }
  }, []);

  // Store raw KYC providers from SDK for verification flow
  const kycProvidersRef = React.useRef<Awaited<ReturnType<InstanceType<typeof KYC.Client>['createVerification']>>>([]);

  /**
   * Fetch providers for a specific region from the SDK
   */
  const loadProviders = React.useCallback(async (region: Region) => {
    if (!kycClientRef.current || !client?.account) {
      setProvidersError('Wallet not connected');
      return;
    }

    setLoadingProviders(true);
    setProvidersError(null);
    setProviders([]);

    try {
      // Create verification request to get providers for this region
      const kycProviders = await kycClientRef.current.createVerification({
        account: client.account,
        countryCodes: [region.code],
      });

      kycProvidersRef.current = kycProviders;

      const providerList: Provider[] = kycProviders.map((p) => ({
        id: p.id,
        name: p.id, // Provider ID serves as the name
        webURL: '', // Will be set when verification starts
      }));

      setProviders(providerList);
    } catch (error) {
      secureLogger.error('[Certificates] Failed to fetch providers:', error);
      setProvidersError('No providers available for this region.');
    } finally {
      setLoadingProviders(false);
    }
  }, [client?.account]);

  const handleStartAddCertificate = () => {
    setStep('region');
    setSelectedRegion(null);
    setSelectedProvider(null);
    setSearchQuery('');
    setConnecting(false);
    // Load regions when starting the flow
    void loadRegions();
  };

  const handleRegionSelect = (region: Region) => {
    setSelectedRegion(region);
    setStep('provider');
    setSelectedProvider(null);
    setConnecting(false);
    // Load providers for this region
    void loadProviders(region);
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
    if (selectedProvider?.webURL) {
      try {
        window.open(selectedProvider.webURL, '_blank', 'noopener,noreferrer');
      } catch {
        // ignore open failures
      }
    }
  };

  const filteredRegions = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return regions;
    return regions.filter((region: Region) =>
      region.name.toLowerCase().includes(query) || region.code.toLowerCase().includes(query),
    );
  }, [searchQuery, regions]);

  const handleClose = () => {
    setStep('list');
    setSelectedRegion(null);
    setSelectedProvider(null);
    setSearchQuery('');
    setConnecting(false);
    // Refresh certificates in case the user completed KYC externally
    void loadCertificates();
  };

  const handleRefresh = () => {
    void loadCertificates();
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
          <>
            {/* Loading State */}
            {loadingCertificates && (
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
                <Loader2 size={32} className="animate-spin" style={{ color: 'var(--accent)' }} />
                <p style={{ fontSize: '13px', color: 'var(--muted)' }}>Loading certificates...</p>
              </div>
            )}

            {/* Error State */}
            {!loadingCertificates && certificateError && (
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
                <AlertCircle size={32} style={{ color: 'var(--danger)' }} />
                <p style={{ fontSize: '13px', color: 'var(--danger)' }}>{certificateError}</p>
                <Button type="button" variant="surface" size="compact" onClick={handleRefresh}>
                  <RefreshCw size={14} style={{ marginRight: 6 }} />
                  Retry
                </Button>
              </div>
            )}

            {/* Empty State */}
            {!loadingCertificates && !certificateError && certificates.length === 0 && (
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
                <div
                  style={{
                    width: 64,
                    height: 64,
                    borderRadius: '50%',
                    background: 'var(--surface-weak)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: 8,
                  }}
                >
                  <ShieldCheck size={28} style={{ color: 'var(--muted)' }} />
                </div>
                <h2 style={{ fontSize: '16px', fontWeight: 600 }}>No Certificates Yet</h2>
                <p style={{ fontSize: '13px', color: 'var(--muted)', maxWidth: 280 }}>
                  Identity certificates verify who you are on the Keeta network. Get verified by a trusted provider.
                </p>
                <Button type="button" variant="primary" onClick={handleStartAddCertificate}>
                  <Plus size={16} style={{ marginRight: 6 }} />
                  Add Certificate
                </Button>
              </div>
            )}

            {/* Certificate List */}
            {!loadingCertificates && !certificateError && certificates.length > 0 && (
              <div style={{ padding: '16px 12px' }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 16,
                  }}
                >
                  <span style={{ fontSize: '13px', color: 'var(--muted)' }}>
                    {certificates.length} certificate{certificates.length !== 1 ? 's' : ''}
                  </span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="compact"
                      onClick={handleRefresh}
                      title="Refresh certificates"
                    >
                      <RefreshCw size={14} />
                    </Button>
                    <Button type="button" variant="primary" size="compact" onClick={handleStartAddCertificate}>
                      <Plus size={14} style={{ marginRight: 4 }} />
                      Add
                    </Button>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {certificates.map((cert, index) => {
                    const issuerName = parseIssuerName(cert.issuerDN);
                    const subjectInfo = parseSubjectInfo(cert.subjectDN);
                    const validity = formatCertificateValidity(cert.notBefore, cert.notAfter);
                    const expiringSoon = cert.isValid && isCertificateExpiringSoon(cert.notAfter);

                    return (
                      <div
                        key={`${cert.issuerDN}-${index}`}
                        style={{
                          padding: '14px 16px',
                          borderRadius: 10,
                          background: 'var(--surface)',
                          border: '1px solid var(--border-weak)',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                          <div style={{ flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                              <ShieldCheck
                                size={16}
                                style={{ color: cert.isValid ? '#22c55e' : 'var(--danger)' }}
                              />
                              <span style={{ fontSize: '14px', fontWeight: 600 }}>
                                {subjectInfo.name || 'Identity Certificate'}
                              </span>
                            </div>
                            <div style={{ fontSize: '12px', color: 'var(--muted)', marginBottom: 4 }}>
                              Issued by: {issuerName}
                            </div>
                            {subjectInfo.email && (
                              <div style={{ fontSize: '12px', color: 'var(--muted)', marginBottom: 4 }}>
                                {subjectInfo.email}
                              </div>
                            )}
                          </div>

                          <div style={{ textAlign: 'right' }}>
                            {cert.isValid ? (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  padding: '2px 8px',
                                  borderRadius: 999,
                                  background: expiringSoon ? '#f59e0b1a' : '#22c55e1a',
                                  color: expiringSoon ? '#f59e0b' : '#22c55e',
                                  fontSize: '11px',
                                  fontWeight: 500,
                                }}
                              >
                                {expiringSoon ? (
                                  <>
                                    <Clock size={12} />
                                    Expiring Soon
                                  </>
                                ) : (
                                  <>
                                    <Check size={12} />
                                    Valid
                                  </>
                                )}
                              </span>
                            ) : (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  padding: '2px 8px',
                                  borderRadius: 999,
                                  background: '#ef44441a',
                                  color: '#ef4444',
                                  fontSize: '11px',
                                  fontWeight: 500,
                                }}
                              >
                                <AlertCircle size={12} />
                                Expired
                              </span>
                            )}
                          </div>
                        </div>

                        <div
                          style={{
                            marginTop: 10,
                            paddingTop: 10,
                            borderTop: '1px solid var(--border-weak)',
                            fontSize: '11px',
                            color: 'var(--muted)',
                          }}
                        >
                          {validity}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}

        {step === 'region' && (
          <div style={{ padding: '0 12px' }}>
            {/* Loading state */}
            {loadingRegions && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  padding: '40px 16px',
                  gap: 12,
                }}
              >
                <Loader2 size={24} className="animate-spin" style={{ color: 'var(--accent)' }} />
                <p style={{ fontSize: '13px', color: 'var(--muted)' }}>Loading regions...</p>
              </div>
            )}

            {/* Error state */}
            {!loadingRegions && regionsError && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  padding: '40px 16px',
                  gap: 12,
                }}
              >
                <AlertCircle size={24} style={{ color: 'var(--danger)' }} />
                <p style={{ fontSize: '13px', color: 'var(--muted)' }}>{regionsError}</p>
                <Button type="button" variant="surface" size="compact" onClick={() => void loadRegions()}>
                  <RefreshCw size={14} style={{ marginRight: 6 }} />
                  Retry
                </Button>
              </div>
            )}

            {/* Region list */}
            {!loadingRegions && !regionsError && regions.length > 0 && (
              <>
                <div style={{ position: 'relative', marginBottom: 16 }}>
                  <Input
                    type="text"
                    placeholder="Search country..."
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    style={{ paddingLeft: 36 }}
                  />
                  <Search
                    size={16}
                    style={{
                      position: 'absolute',
                      left: 12,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--muted)',
                    }}
                  />
                </div>
                <Card padded={false}>
                  <div
                    style={{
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
                          padding: '12px 14px',
                          border: 'none',
                          background: 'transparent',
                          borderBottom: '1px solid var(--border-weak)',
                          cursor: 'pointer',
                          transition: 'background 0.15s ease',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.background = 'var(--surface-strong)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.background = 'transparent';
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <CountryFlag code={region.code} size={24} />
                          <span style={{ fontSize: '14px', fontWeight: 500, color: 'var(--foreground)' }}>
                            {region.name}
                          </span>
                        </div>
                        <ChevronRight size={16} style={{ color: 'var(--muted)' }} />
                      </button>
                    ))}
                  </div>
                </Card>
              </>
            )}

            <div style={{ marginTop: 16 }}>
              <Button type="button" variant="surface" size="compact" onClick={handleClose}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {step === 'provider' && (
          <div style={{ padding: '0 12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
              <Button
                type="button"
                onClick={() => setStep('region')}
                variant="ghost"
                size="compact"
              >
                <ArrowLeft size={14} />
              </Button>
              {selectedRegion && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CountryFlag code={selectedRegion.code} size={20} />
                  <span style={{ fontSize: '14px', color: 'var(--foreground)' }}>{selectedRegion.name}</span>
                </div>
              )}
            </div>

            {/* Loading state */}
            {loadingProviders && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  padding: '40px 16px',
                  gap: 12,
                }}
              >
                <Loader2 size={24} className="animate-spin" style={{ color: 'var(--accent)' }} />
                <p style={{ fontSize: '13px', color: 'var(--muted)' }}>Loading providers...</p>
              </div>
            )}

            {/* Error state */}
            {!loadingProviders && providersError && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  padding: '40px 16px',
                  gap: 12,
                }}
              >
                <AlertCircle size={24} style={{ color: 'var(--muted)' }} />
                <p style={{ fontSize: '13px', color: 'var(--muted)' }}>{providersError}</p>
              </div>
            )}

            {/* Provider list */}
            {!loadingProviders && !providersError && providers.length > 0 && (
              <Card padded={false}>
                {providers.map((provider, idx) => (
                  <button
                    key={provider.id}
                    type="button"
                    onClick={() => handleProviderSelect(provider)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '14px 16px',
                      border: 'none',
                      background: 'transparent',
                      borderBottom: idx < providers.length - 1 ? '1px solid var(--border-weak)' : 'none',
                      cursor: 'pointer',
                      transition: 'background 0.15s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = 'var(--surface-strong)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent';
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <ShieldCheck size={16} style={{ color: 'var(--accent)' }} />
                          <span style={{ fontSize: '14px', fontWeight: 600 }}>{provider.name}</span>
                        </div>
                      </div>
                      <ChevronRight size={16} style={{ color: 'var(--muted)' }} />
                    </div>
                  </button>
                ))}
              </Card>
            )}

            <div style={{ marginTop: 16 }}>
              <Button type="button" variant="surface" size="compact" onClick={handleClose}>
                Cancel
              </Button>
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
                <Loader2 size={32} className="animate-spin" style={{ color: 'var(--accent)' }} />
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
                <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: 4 }}>Ready to Verify</div>
                <p style={{ fontSize: '13px', color: 'var(--muted)', maxWidth: 280, lineHeight: 1.5 }}>
                  We&apos;ll open the provider&apos;s verification page in a new tab. Complete their process to receive your identity certificate.
                </p>
              </div>
              <Button type="button" variant="primary" onClick={handleConnectedContinue}>
                <ExternalLink size={16} style={{ marginRight: 6 }} />
                Continue to Provider
              </Button>
              <div style={{ marginTop: 8 }}>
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
