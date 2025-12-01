import React from 'react';
import {
  ArrowLeft,
  Loader2,
  Sparkles,
  Upload,
  Trash2,
  ChevronDown,
  Plus
} from 'lucide-react';
import { z } from 'zod';
import { useUserClient } from '~/lib/use-user-client';
import { useMountedRef } from '~/lib/use-mounted-ref';
import { createTokenWithMetadata } from '~/lib/token-creation';
import { compressImageForMetadata } from '~/lib/image-compression';
import { useTokenOperationFeeQuote } from '~/lib/use-token-operation-fee-quote';
import { BackButton, Button } from '~/components/ui';
import ActionButton from './components/ActionButton';
import { secureLogger } from '~/lib/secure-logger';

type TokenCreationMetadataDraft = {
  ticker: string;
  decimalPlaces: string;
  supply: string;
  access: 'private' | 'public';
  name: string;
  icon?: {
    type: 'image';
    imageData: string;
    format: 'base64';
    mimeType: string;
  };
};

type CreateTokenProps = {
  onBack?: () => void;
};

const TokenCreationFormSchema = z.object({
  name: z.string().trim().min(1, 'Token name is required.'),
  ticker: z
    .string()
    .trim()
    .min(1, 'Token ticker is required.')
    .max(4, 'Token ticker must be between 1 and 4 characters.')
    .regex(/^[A-Z]+$/, 'Token ticker must be letters only (A-Z).'),
  supply: z
    .string()
    .trim()
    .regex(/^[0-9]+$/, 'Token supply must be a positive integer.')
    .refine((value) => {
      try {
        return BigInt(value) > 0n;
      } catch {
        return false;
      }
    }, 'Token supply must be a positive integer.'),
  decimals: z
    .string()
    .trim()
    .regex(/^(?:[0-9]|1[0-8])$/, 'Token decimal places must be between 0 and 18.')
    .transform((value) => Number.parseInt(value, 10)),
  access: z.enum(['private', 'public'])
});

const CreateToken: React.FC<CreateTokenProps> = ({ onBack }) => {
  const { client } = useUserClient();
  const mountedRef = useMountedRef();

  // Form state
  const [tokenName, setTokenName] = React.useState('');
  const [tokenTicker, setTokenTicker] = React.useState('');
  const [tokenSupply, setTokenSupply] = React.useState('');
  const [tokenDecimals, setTokenDecimals] = React.useState('8');
  const [tokenAccess, setTokenAccess] = React.useState<'private' | 'public'>('public');
  const [uploadedImage, setUploadedImage] = React.useState<string | null>(null);
  const [tokenImageError, setTokenImageError] = React.useState<string | null>(null);
  const [tokenLoading, setTokenLoading] = React.useState(false);
  const [showScrollHint, setShowScrollHint] = React.useState(false);

  // Form refs
  const formRef = React.useRef<HTMLFormElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const formId = 'createTokenForm';

  // Form errors
  const [errors, setErrors] = React.useState<{
    name?: string;
    ticker?: string;
    supply?: string;
    decimals?: string;
    form?: string;
  }>({});

  // Clear field error
  const clearFieldError = React.useCallback((field: keyof typeof errors) => {
    setErrors(prev => {
      const newErrors = { ...prev };
      delete newErrors[field];
      return newErrors;
    });
  }, []);

  // Check if form content overflows and show scroll hint
  React.useEffect(() => {
    const checkOverflow = () => {
      if (formRef.current) {
        const isOverflowing = formRef.current.scrollHeight > formRef.current.clientHeight;
        setShowScrollHint(isOverflowing);
      }
    };

    checkOverflow();
    window.addEventListener('resize', checkOverflow);
    return () => window.removeEventListener('resize', checkOverflow);
  }, []);

  const tokenSupplyBaseUnits = React.useMemo(() => {
    const trimmedSupply = tokenSupply.trim();
    if (!trimmedSupply || !/^[0-9]+$/.test(trimmedSupply)) {
      return undefined;
    }

    const decimalsNumber = Number.parseInt(tokenDecimals, 10);
    if (!Number.isFinite(decimalsNumber) || decimalsNumber < 0 || decimalsNumber > 18) {
      return undefined;
    }

    try {
      const supplyAsBigInt = BigInt(trimmedSupply);
      if (supplyAsBigInt <= 0n) {
        return undefined;
      }

      const decimalMultiplier = BigInt(10) ** BigInt(decimalsNumber);
      return supplyAsBigInt * decimalMultiplier;
    } catch {
      return undefined;
    }
  }, [tokenSupply, tokenDecimals]);

  // Operation fee calculation
  const { feeKta, loading: feeLoading, error: feeError, isEnabled: isFeeEnabled } = useTokenOperationFeeQuote({
    client: client || undefined,
    operation: 'createToken',
    amount: tokenSupplyBaseUnits,
    accessMode: tokenAccess,
    enabled: Boolean(client),
    requireTokenAddress: false
  });

  // Handle image upload
  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith('image/')) {
      setTokenImageError('Please select a valid image file.');
      return;
    }

    // Validate file size (5MB limit)
    if (file.size > 5 * 1024 * 1024) {
      setTokenImageError('Image size must be less than 5MB.');
      return;
    }

    try {
      const compressedBase64 = await compressImageForMetadata(file);
      // compressImageForMetadata returns WebP, so we must use the correct MIME type
      const compressedDataUrl = `data:image/webp;base64,${compressedBase64}`;

      if (!mountedRef.current) {
        return;
      }

      setUploadedImage(compressedDataUrl);
      setTokenImageError(null);

      // Surface an error if the compressed asset still exceeds the metadata budget
      // V2 Metadata Structure for size calculation
      const metadataV2 = {
        ticker: tokenTicker || 'TICK', // Estimate with placeholder if empty
        decimalPlaces: Number(tokenDecimals) || 8,
        accessMode: tokenAccess,
        v: '2',
        icon: compressedBase64,
        iconType: 'image/webp'
      };

      const metadataJson = JSON.stringify(metadataV2);
      const metadataBase64Length = btoa(metadataJson).length;

      if (metadataBase64Length > 5464) {
        setTokenImageError('Image exceeds the metadata limit even after compression. Try a smaller image.');
      }
    } catch (error) {
      secureLogger.error('Error uploading image:', error);
      if (mountedRef.current) {
        setUploadedImage(null);
        setTokenImageError('Failed to upload image.');
      }
    }
  };

  // Handle image button click (upload or delete)
  const handleImageButtonClick = () => {
    if (uploadedImage) {
      setUploadedImage(null);
      setTokenImageError(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } else {
      fileInputRef.current?.click();
    }
  };

  // Handle token creation
  const handleCreateToken = React.useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      if (!client) {
        setErrors({ form: 'Connect your wallet before creating a token.' });
        secureLogger.warn('handleCreateToken aborted: no client');
        return;
      }

      setTokenLoading(true);
      setErrors({});

      try {
        const validationResult = TokenCreationFormSchema.safeParse({
          name: tokenName,
          ticker: tokenTicker,
          supply: tokenSupply,
          decimals: tokenDecimals,
          access: tokenAccess
        });

        if (!validationResult.success) {
          const nextErrors: typeof errors = {};
          for (const issue of validationResult.error.issues) {
            const field = issue.path[0];
            if (field === 'name' || field === 'ticker' || field === 'supply' || field === 'decimals') {
              nextErrors[field] = issue.message;
            }
          }
          setErrors(nextErrors);
          return;
        }

        const { name, ticker, supply, decimals, access } = validationResult.data;

        // Convert the user-entered supply to base units by applying the decimals
        const actualSupply = BigInt(supply) * (BigInt(10) ** BigInt(decimals));

        // Create metadata object with ticker and icon data
        // V2 Structure
        const metadata: TokenCreationMetadataDraft = {
          ticker,
          decimalPlaces: decimals.toString(),
          supply: actualSupply.toString(),
          access,
          name
        };

        // Attach icon metadata when available
        if (uploadedImage) {
          secureLogger.debug('Processing uploaded image for metadata...');
          try {
            const rawBase64 = uploadedImage.split(',')[1];
            if (rawBase64 && rawBase64.length > 0) {
              // Calculate the serialized V2 payload size
              const metadataV2 = {
                ticker,
                decimalPlaces: decimals,
                accessMode: access,
                v: '2',
                icon: rawBase64,
                iconType: uploadedImage.split(';')[0].split(':')[1] || 'image/webp'
              };

              const metadataJson = JSON.stringify(metadataV2);
              const metadataBase64Length = btoa(metadataJson).length;

              if (metadataBase64Length > 5464) {
                setTokenImageError('Image exceeds the metadata limit even after compression. Try a smaller image.');
                return;
              }

              // Add icon to metadata draft (internal use)
              metadata.icon = {
                type: 'image',
                imageData: rawBase64,
                format: 'base64',
                mimeType: uploadedImage.split(';')[0].split(':')[1] || 'image/webp'
              };
            }
          } catch (error) {
            secureLogger.error('Error processing image metadata:', error);
            setTokenImageError('Failed to process image metadata.');
            return;
          }
        }

        // Create the token using the shared helper (expects param object)
        secureLogger.debug('Calling createTokenWithMetadata with params', {
          name,
          initialSupply: actualSupply.toString(),
          ticker,
          decimalPlaces: decimals,
          accessMode: access,
          hasIcon: !!uploadedImage
        });

        const result = await createTokenWithMetadata({
          client,
          name,
          initialSupply: actualSupply,
          ticker,
          decimalPlaces: decimals,
          accessMode: access,
          icon: uploadedImage
            ? {
              type: 'image',
              imageData: uploadedImage
            }
            : undefined
          // kisMetadata removed as we are using V2 flattened structure handled by buildMetadata
        });

        secureLogger.info('Token creation successful', { tokenAddress: result.tokenAddress });

        // Send optimistic history record
        try {
          const network = await chrome.storage.local.get('network');
          const session = await chrome.storage.local.get('session');
          const accountAddress = (session.session as { accountKey?: string })?.accountKey;

          if (accountAddress && network.network) {
            void chrome.runtime.sendMessage({
              type: 'TRANSACTION_SUBMITTED',
              transactionHash: result.transactionHash,
              timestamp: Date.now(),
              optimisticRecord: {
                network: network.network,
                accountAddress,
                tokenAddress: result.tokenAddress,
                timestamp: Date.now(),
                data: {
                  hash: result.transactionHash,
                  timestamp: Date.now(),
                  type: 3, // CREATE_IDENTIFIER type (approximate)
                  token: result.tokenAddress
                },
                fingerprint: result.transactionHash
              }
            });
          }
        } catch (error) {
          secureLogger.warn('Failed to send optimistic record for token creation', error);
        }

        // Reset form on success
        setTokenName('');
        setTokenTicker('');
        setTokenSupply('');
        setTokenDecimals('8');
        setTokenAccess('public');
        setUploadedImage(null);
        setTokenImageError(null);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }

        // Navigate back to dashboard
        if (onBack) {
          onBack();
        }

      } catch (error) {
        secureLogger.error('Error creating token', error);
        setErrors({ form: 'Failed to create token. Please try again.' });
      } finally {
        if (mountedRef.current) {
          setTokenLoading(false);
        }
      }
    },
    [
      client,
      tokenName,
      tokenTicker,
      tokenSupply,
      tokenDecimals,
      tokenAccess,
      uploadedImage,
      mountedRef,
      onBack
    ]
  );

  return (
    <div className="developer-page contacts-page">
      <div className="contacts-navbar developer-navbar">
        <div className="contacts-navbar-left">
          {onBack ? (
            <BackButton onClick={onBack} icon={<ArrowLeft size={14} />}>
              Back
            </BackButton>
          ) : null}
        </div>
        <div className="contacts-navbar-center" />
        <div className="contacts-navbar-right">
          <div className="contacts-navbar-title">
            <Plus size={16} />
            <span>Create Token</span>
          </div>
        </div>
      </div>

      <div className="developer-container">
        <div className="contacts-content developer-content developer-content--token-form developer-content--create-token token-form-page">
          <div className="token-form-layout">
            <div className="unified-page-header token-form-header">
              <h1>Create Token</h1>
              <p>Deploy a new token on the Keeta network</p>
            </div>

            <div className="token-form-body">
              <form
                id={formId}
                className="developer-form token-form"
                onSubmit={handleCreateToken}
                ref={formRef}
              >
                <div className="token-form-fields">
                  {/* Upload Preview Row - Integrated Design */}
                  <div className="upload-preview-row">
                    <div className="upload-preview-container">
                      {/* Clickable Icon Circle */}
                      <button
                        type="button"
                        className="icon-circle icon-circle--clickable"
                        onClick={handleImageButtonClick}
                        disabled={tokenLoading}
                        aria-label={uploadedImage ? "Delete token icon" : "Upload token icon"}
                      >
                        {uploadedImage ? (
                          <>
                            <img
                              src={uploadedImage}
                              alt="Token icon preview"
                              className="uploaded-image"
                            />
                            <div className="icon-circle-overlay">
                              <Trash2 size={24} />
                            </div>
                          </>
                        ) : (
                          <div className="upload-placeholder-wrapper">
                            <Upload size={24} className="upload-placeholder" />
                          </div>
                        )}
                      </button>

                      {/* Hidden file input */}
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleImageUpload}
                        disabled={tokenLoading}
                        className="hidden-file-input"
                        aria-label="Token icon image upload"
                      />

                      {/* Upload info and metadata size below circle */}
                      <div className="upload-info-container">
                        <span className="upload-info-text">Upload square image</span>

                        {/* KIS Data Size Indicator */}
                        {(() => {
                          let kisBase64Length = 0;
                          let isOverLimit = false;

                          if (uploadedImage) {
                            const rawBase64Data = uploadedImage.split(',')[1];
                            // V2 Metadata Size Check
                            const metadataV2 = {
                              ticker: tokenTicker || 'TICK',
                              decimalPlaces: Number(tokenDecimals) || 8,
                              accessMode: tokenAccess,
                              v: '2',
                              icon: rawBase64Data,
                              iconType: uploadedImage.split(';')[0].split(':')[1] || 'image/webp'
                            };
                            const metadataJson = JSON.stringify(metadataV2);
                            kisBase64Length = btoa(metadataJson).length;
                            isOverLimit = kisBase64Length > 5464;
                          }

                          return (
                            <span className={`upload-metadata-size ${isOverLimit ? 'upload-metadata-size--error' : uploadedImage ? 'upload-metadata-size--success' : ''}`}>
                              {uploadedImage ? (isOverLimit ? 'Image exceeds limit' : 'Image uploaded') : 'No image uploaded'}
                            </span>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  {/* Error Display */}
                  {tokenImageError ? (
                    <p className="field-error" role="alert">{tokenImageError}</p>
                  ) : null}

                  {/* Token Name and Symbol Row */}
                  {errors.form ? (
                    <p className="field-error" role="alert">{errors.form}</p>
                  ) : null}
                  <div className="create-token-row">
                    <div className="create-token-field create-token-field--name">
                      <h3 className="send-section-title">Token Name</h3>
                      <div className={`tip-input-wrapper ${errors.name ? 'input-error' : ''}`}>
                        <input
                          value={tokenName}
                          onChange={(e) => {
                            setTokenName(e.target.value);
                            clearFieldError('name');
                          }}
                          disabled={tokenLoading}
                          placeholder="Enter token name"
                          className={`tip-input ${errors.name ? 'input-error-text' : ''}`}
                        />
                      </div>
                      {errors.name && (
                        <p className="field-error">{errors.name}</p>
                      )}
                    </div>

                    <div className="create-token-field create-token-field--ticker">
                      <h3 className="send-section-title">Token Ticker</h3>
                      <div className={`tip-input-wrapper ${errors.ticker ? 'input-error' : ''}`}>
                        <input
                          value={tokenTicker}
                          onChange={(e) => {
                            const upperValue = e.target.value.toUpperCase();
                            // Restrict input to uppercase alphanumeric characters for compatibility
                            const filteredValue = upperValue.replace(/[^A-Z0-9]/g, '');
                            setTokenTicker(filteredValue);

                            if (/[0-9]/.test(filteredValue)) {
                              setErrors(prev => ({ ...prev, ticker: "Token ticker must be letters only (A-Z)." }));
                            } else {
                              clearFieldError('ticker');
                            }
                          }}
                          onBlur={() => {
                            // Re-run sanitization on blur to catch pasted characters
                            const filteredValue = tokenTicker.replace(/[^A-Z0-9]/g, '');
                            if (filteredValue !== tokenTicker) {
                              setTokenTicker(filteredValue);
                            }
                          }}
                          maxLength={4}
                          disabled={tokenLoading}
                          placeholder="DEMO"
                          className={`tip-input ${errors.ticker ? 'input-error-text' : ''}`}
                        />
                      </div>
                      {errors.ticker && (
                        <p className="field-error">{errors.ticker}</p>
                      )}
                    </div>
                  </div>

                  {/* Supply and Decimals Row */}
                  <div className="create-token-row">
                    <div className="create-token-field create-token-field--supply">
                      <h3 className="send-section-title">Supply</h3>
                      <div className={`tip-input-wrapper ${errors.supply ? 'input-error' : ''}`}>
                        <input
                          type="text"
                          inputMode="decimal"
                          pattern="[0-9,]*\.?[0-9]*"
                          value={tokenSupply.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                          onChange={(e) => {
                            const rawValue = e.target.value.replace(/,/g, '').replace(/[^0-9.]/g, '');
                            setTokenSupply(rawValue);
                            clearFieldError('supply');
                          }}
                          disabled={tokenLoading}
                          placeholder="Total amount of tokens to be created"
                          className={`tip-input ${errors.supply ? 'input-error-text' : ''}`}
                        />
                      </div>
                      {errors.supply && (
                        <p className="field-error">{errors.supply}</p>
                      )}
                    </div>

                    <div className="create-token-field create-token-field--decimals">
                      <h3 className="send-section-title">Decimal Places</h3>
                      <div className={`tip-input-wrapper ${errors.decimals ? 'input-error' : ''}`}>
                        <input
                          type="number"
                          value={tokenDecimals}
                          onChange={(e) => {
                            setTokenDecimals(e.target.value);
                            clearFieldError('decimals');
                          }}
                          disabled={tokenLoading}
                          placeholder="8"
                          min="0"
                          max="18"
                          className={`tip-input ${errors.decimals ? 'input-error-text' : ''}`}
                        />
                      </div>
                      {errors.decimals && (
                        <p className="field-error">{errors.decimals}</p>
                      )}
                    </div>
                  </div>

                  {/* Divider */}
                  <div className="create-token-divider" />

                  {/* Access Mode */}
                  <div className="access-mode-section">
                    <label className="access-mode-label">Access Mode</label>
                    <div className="access-mode-toggle">
                      <div className={`toggle-background ${tokenAccess === 'private' ? 'toggle-left' : 'toggle-right'}`} />
                      <Button
                        type="button"
                        onClick={() => setTokenAccess('private')}
                        disabled={tokenLoading}
                        className={`toggle-button ${tokenAccess === 'private' ? 'toggle-active' : 'toggle-inactive'}`}
                        variant="surface"
                        size="compact"
                      >
                        Private
                      </Button>
                      <Button
                        type="button"
                        onClick={() => setTokenAccess('public')}
                        disabled={tokenLoading}
                        className={`toggle-button ${tokenAccess === 'public' ? 'toggle-active' : 'toggle-inactive'}`}
                        variant="surface"
                        size="compact"
                      >
                        Public
                      </Button>
                    </div>
                  </div>
                </div>
              </form>
            </div>

            <div className="pinned-actions token-form-actions">
              <div className="operation-fee-row">
                <span className="operation-fee-label">Operation Fee:</span>
                <span className="operation-fee-value">
                  {!isFeeEnabled
                    ? '-'
                    : feeLoading
                      ? <span className="btn-spinner" role="status" aria-label="Calculating fee" />
                      : feeError
                        ? 'Error'
                        : (feeKta ?? '—')}
                </span>
              </div>
              <ActionButton
                type="submit"
                form={formId}
                label={tokenLoading ? 'Creating...' : 'Create token'}
                icon={tokenLoading ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
                variant="primary"
                fullWidth
                disabled={tokenLoading || !tokenName || !tokenTicker || !tokenSupply}
              />
            </div>

            {/* Scroll hint arrow */}
            {showScrollHint && (
              <div className="scroll-hint-arrow">
                <ChevronDown size={20} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default CreateToken;
