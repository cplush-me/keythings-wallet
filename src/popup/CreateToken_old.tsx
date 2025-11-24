import React from 'react';
import {
  ArrowLeft,
  Loader2,
  Sparkles,
  Upload,
  Trash2,
  ChevronDown,
} from 'lucide-react';
import { Button, Input } from '~/components/ui';
import { useUserClient } from '~/lib/use-user-client';
import { useMountedRef } from '~/lib/use-mounted-ref';
import { createTokenWithMetadata } from '~/lib/token-creation';
import { compressImageForMetadata } from '~/lib/image-compression';
// Removed unused settings import
// Removed unused keeta provider import
import ActionButton from './components/ActionButton';
import { secureLogger } from '~/lib/secure-logger';

type TokenCreationMetadataDraft = {
  symbol: string;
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

// Removed unused CreateTokenPhase type

const CreateToken: React.FC<CreateTokenProps> = ({ onBack }) => {
  const { client } = useUserClient();
  // Removed unused unlockSession
  const mountedRef = useMountedRef();

  // Phase management
  // Removed unused currentPhase state
  // Removed unused tokenData/createdToken state

  // Form state
  const [tokenName, setTokenName] = React.useState('');
  const [tokenSymbol, setTokenSymbol] = React.useState('');
  const [tokenSupply, setTokenSupply] = React.useState('');
  const [tokenDecimals, setTokenDecimals] = React.useState('8');
  const [tokenAccess, setTokenAccess] = React.useState<'private' | 'public'>('public');
  const [uploadedImage, setUploadedImage] = React.useState<string | null>(null);
  const [tokenImageError, setTokenImageError] = React.useState<string | null>(null);
  const [tokenLoading, setTokenLoading] = React.useState(false);
  const [showScrollHint, setShowScrollHint] = React.useState(false);

  // Password verification state
  // Removed unused password state

  // Form refs
  const formRef = React.useRef<HTMLFormElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  // Form errors
  const [errors, setErrors] = React.useState<{
    name?: string;
    symbol?: string;
    supply?: string;
    decimals?: string;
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
      const compressedDataUrl = `data:image/jpeg;base64,${compressedBase64}`;

      if (!mountedRef.current) {
        return;
      }

      setUploadedImage(compressedDataUrl);
      setTokenImageError(null);

      // Surface an error if the compressed asset still exceeds the metadata budget
      const kisData = {
        version: '1.0',
        icon: {
          type: 'image',
          imageData: compressedBase64,
          format: 'base64',
          mimeType: 'image/jpeg'
        }
      };
      const kisJson = JSON.stringify(kisData);
      const kisBase64Length = btoa(kisJson).length;

      if (kisBase64Length > 5464) {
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

  // Handle form submission - validate and move to password phase if needed
  const handleFormSubmit = React.useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      if (!client) return;

      setErrors({});

      try {
        // Validate required fields
        if (!tokenName.trim()) {
          setErrors({ name: "Token name is required." });
          return;
        }

        if (!tokenSymbol.trim()) {
          setErrors({ symbol: "Token symbol is required." });
          return;
        }

        if (!tokenSupply.trim()) {
          setErrors({ supply: "Token supply is required." });
          return;
        }

        const supplyNumber = parseFloat(tokenSupply);
        if (isNaN(supplyNumber) || supplyNumber <= 0) {
          setErrors({ supply: "Token supply must be a positive number." });
          return;
        }

        if (!tokenDecimals.trim()) {
          setErrors({ decimals: "Token decimal places is required." });
          return;
        }

        const decimalsNumber = parseInt(tokenDecimals);
        
        if (isNaN(decimalsNumber) || decimalsNumber < 0 || decimalsNumber > 18) {
          setErrors({ decimals: "Token decimal places must be between 0 and 18." });
          return;
        }

        // Convert the user-entered supply to base units by applying the decimals
        const actualSupply = BigInt(tokenSupply) * (BigInt(10) ** BigInt(decimalsNumber));
        
        // Create metadata object with symbol and icon data
        const metadata: TokenCreationMetadataDraft = {
          symbol: tokenSymbol,
          decimalPlaces: decimalsNumber.toString(),
          supply: actualSupply.toString(),
          access: tokenAccess,
          name: tokenName
        };
        
        // Attach icon metadata when available
        if (uploadedImage) {
          try {
            const rawBase64 = uploadedImage.split(',')[1];
            if (rawBase64 && rawBase64.length > 0) {
              // Calculate the serialized KIS payload size
              const kisData = {
                version: '1.0',
                icon: {
                  type: 'image',
                  imageData: rawBase64,
                  format: 'base64',
                  mimeType: uploadedImage.split(';')[0].split(':')[1]
                }
              };

              const kisJson = JSON.stringify(kisData);
              const kisBase64Length = btoa(kisJson).length;
              
              if (kisBase64Length > 5464) {
                setTokenImageError('Image exceeds the metadata limit even after compression. Try a smaller image.');
                return;
              }

              // Add icon to metadata
              metadata.icon = {
                type: 'image',
                imageData: rawBase64,
                format: 'base64',
                mimeType: uploadedImage.split(';')[0].split(':')[1]
              };
            }
          } catch (error) {
            secureLogger.error('Error processing image metadata:', error);
            setTokenImageError('Failed to process image metadata.');
            return;
          }
        }

        // Create the token using the shared helper (expects param object)
        await createTokenWithMetadata({
          client,
          name: tokenName,
          initialSupply: actualSupply,
          symbol: tokenSymbol,
          decimals: decimalsNumber,
          accessMode: tokenAccess,
          icon: uploadedImage
            ? {
                type: 'image',
                imageData: uploadedImage,
              }
            : undefined,
          kisMetadata: metadata.icon
            ? {
                version: '1.0',
                icon: {
                  type: 'image',
                  imageData: metadata.icon.imageData,
                  format: 'base64',
                  mimeType: metadata.icon.mimeType,
                },
              }
            : undefined,
        });

        // Reset form on success
        setTokenName('');
        setTokenSymbol('');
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
        secureLogger.error('Error creating token:', error);
        setErrors({ name: 'Failed to create token. Please try again.' });
      } finally {
        if (mountedRef.current) {
          setTokenLoading(false);
        }
      }
    },
    [
      client,
      tokenName,
      tokenSymbol,
      tokenSupply,
      tokenDecimals,
      tokenAccess,
      uploadedImage,
      mountedRef,
      onBack,
    ]
  );

  return (
    <div className="developer-page contacts-page">
      <div className="contacts-navbar developer-navbar">
        <div className="contacts-navbar-left">
            {onBack && (
            <Button type="button" className="back-chip" onClick={onBack} variant="ghost" size="compact">
              <ArrowLeft size={14} />
              <span>Back</span>
            </Button>
          )}
        </div>
        <div className="contacts-navbar-center" />
        <div className="contacts-navbar-right">
          <div className="contacts-navbar-title developer-navbar-title">
            <Sparkles size={16} />
            <span>Create Token</span>
          </div>
        </div>
      </div>

      <div className="contacts-content developer-content developer-content--create-token">
        <div className="unified-page-header">
          <h1>Create Token</h1>
          <p>Create a new token on the Keeta Network</p>
        </div>
        
        <form className="developer-form" onSubmit={handleFormSubmit} ref={formRef}>
          {/* Token Icon Section */}
          <div className="token-icon-section">
            <div className="token-icon-content">
              <div className="upload-icon-section">
                <div className="upload-preview-row">
                  <div className="icon-preview">
                    <div className="icon-circle">
                      {uploadedImage ? (
                        <img
                          src={uploadedImage}
                          alt="Token icon preview"
                          className="uploaded-image"
                        />
                      ) : (
                        <Upload size={20} className="upload-placeholder" />
                      )}
                    </div>
                  </div>

                  <div className="upload-controls">
                    <div className="upload-info">
                      <span>Upload square image (256x256 recommended)</span>
                    </div>

                    <div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleImageUpload}
                        disabled={tokenLoading}
                        className="hidden-file-input"
                        aria-label="Token icon image upload"
                      />
                      <Button
                        type="button"
                        className="settings-actions-button"
                        onClick={handleImageButtonClick}
                        disabled={tokenLoading}
                        variant="surface"
                        size="compact"
                      >
                        {uploadedImage ? <Trash2 size={16} /> : <Upload size={16} />}
                        <span>{uploadedImage ? "Delete Image" : "Choose Image"}</span>
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {tokenImageError ? (
              <p className="field-error" role="alert">{tokenImageError}</p>
            ) : null}

            {/* KIS Data Size Indicator */}
            {uploadedImage && (() => {
              // Calculate the serialized KIS payload size
              const rawBase64Data = uploadedImage.split(',')[1];
              const kisData = {
                version: '1.0',
                icon: {
                  type: 'image',
                  imageData: rawBase64Data,
                  format: 'base64',
                  mimeType: uploadedImage.split(';')[0].split(':')[1]
                }
              };
              const kisJson = JSON.stringify(kisData);
              const kisBase64Length = btoa(kisJson).length;
              const isOverLimit = kisBase64Length > 5464;
              const percentage = Math.round((kisBase64Length / 5464) * 100);

              return (
                <div className="token-kis-stack" role="status" aria-live="polite">
                  <div className="token-kis-row">
                    <span className="token-kis-label">Blockchain Data Size</span>
                    <span className={`token-kis-value ${isOverLimit ? 'token-kis-value--error' : 'token-kis-value--success'}`}>
                      {kisBase64Length.toLocaleString()} / 5,464 chars ({percentage}%)
                    </span>
                  </div>

                  {/* Progress bar */}
                  <div className="token-kis-progress" aria-hidden="true">
                    <progress
                      className={`token-kis-progress-bar ${isOverLimit ? 'token-kis-progress-bar--error' : 'token-kis-progress-bar--success'}`}
                      value={Math.min(kisBase64Length, 5464)}
                      max={5464}
                      aria-valuemin={0}
                      aria-valuemax={5464}
                      aria-valuenow={kisBase64Length}
                    />
                  </div>

                  {isOverLimit && (
                    <div className="token-kis-helper token-kis-helper--error">
                      <span className="token-kis-helper-icon" aria-hidden="true">⚠️</span>
                      <span>
                        <strong>Warning:</strong> Image exceeds the metadata limit. Try a smaller image or PNG format with compression.
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Token Name */}
          <div className="token-field-section">
            <div className={`token-input-wrapper ${errors.name ? 'input-error' : ''}`}>
              <span className="token-field-label">Token Name:</span>
              <input
                value={tokenName}
                onChange={(e) => {
                  setTokenName(e.target.value);
                  clearFieldError('name');
                }}
                disabled={tokenLoading}
                placeholder="Enter token name"
                className={`token-input ${errors.name ? 'input-error-text' : ''}`}
              />
            </div>
            {errors.name && (
              <p className="field-error">{errors.name}</p>
            )}
          </div>

          {/* Token Symbol */}
          <div className="token-field-section">
            <div className={`token-input-wrapper ${errors.symbol ? 'input-error' : ''}`}>
              <span className="token-field-label">Token Symbol:</span>
              <input
                value={tokenSymbol}
                onChange={(e) => {
                  const upperValue = e.target.value.toUpperCase();
                  // Restrict input to uppercase alphanumeric characters for compatibility
                  const filteredValue = upperValue.replace(/[^A-Z0-9]/g, '');
                  setTokenSymbol(filteredValue);
                  clearFieldError('symbol');
                }}
                onBlur={() => {
                  // Re-run sanitization on blur to catch pasted characters
                  const filteredValue = tokenSymbol.replace(/[^A-Z0-9]/g, '');
                  if (filteredValue !== tokenSymbol) {
                    setTokenSymbol(filteredValue);
                  }
                }}
                maxLength={4}
                disabled={tokenLoading}
                placeholder="DEMO"
                className={`token-input ${errors.symbol ? 'input-error-text' : ''}`}
              />
            </div>
            {errors.symbol && (
              <p className="field-error">{errors.symbol}</p>
            )}
          </div>

          {/* Supply */}
          <div className="token-field-section">
            <div className={`token-input-wrapper ${errors.supply ? 'input-error' : ''}`}>
              <span className="token-field-label">Supply:</span>
              <input
                type="text"
                value={tokenSupply.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                onChange={(e) => {
                  const rawValue = e.target.value.replace(/,/g, '').replace(/[^0-9.]/g, '');
                  setTokenSupply(rawValue);
                  clearFieldError('supply');
                }}
                disabled={tokenLoading}
                placeholder="Total amount of tokens to be created"
                className={`token-input ${errors.supply ? 'input-error-text' : ''}`}
              />
            </div>
            {errors.supply && (
              <p className="field-error">{errors.supply}</p>
            )}
          </div>

          {/* Decimals */}
          <div className="token-field-section">
            <div className={`token-input-wrapper ${errors.decimals ? 'input-error' : ''}`}>
              <span className="token-field-label">Decimal Places:</span>
              <Input
                type="number"
                value={tokenDecimals}
                onChange={(e) => {
                  setTokenDecimals(e.target.value);
                  clearFieldError('decimals');
                }}
                disabled={tokenLoading}
                placeholder="Number of decimal places (e.g., 8 for 0.00000001)"
                min="0"
                max="18"
                className={`token-input ${errors.decimals ? 'input-error-text' : ''}`}
              />
            </div>
            {errors.decimals && (
              <p className="field-error">{errors.decimals}</p>
            )}
          </div>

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

          <ActionButton
            type="submit"
            label={tokenLoading ? 'Creating...' : 'Create token'}
            icon={tokenLoading ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
            variant="primary"
            fullWidth
            disabled={tokenLoading || !tokenName || !tokenSymbol || !tokenSupply}
          />
        </form>
        
        {/* Scroll hint arrow */}
        {showScrollHint && (
          <div className="scroll-hint-arrow">
            <ChevronDown size={20} />
          </div>
        )}
      </div>
    </div>
  );
};

export default CreateToken;
