/**
 * Hardware Security Module (HSM) integration using WebAuthn
 * Provides hardware-backed key storage for maximum security
 */

type _HardwareKeyInfo = {
  credentialId: string;
  publicKey: Uint8Array;
  createdAt: number;
  keyType: 'wallet-seed' | 'encryption-key';
};

type HardwareSecurityOptions = {
  requireUserVerification?: boolean;
  authenticatorAttachment?: 'platform' | 'cross-platform';
  timeout?: number;
};

function toExactArrayBuffer(view: Uint8Array): ArrayBuffer {
  if (view.buffer instanceof ArrayBuffer && view.byteOffset === 0 && view.byteLength === view.buffer.byteLength) {
    return view.buffer;
  }

  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

class HardwareSecurityManager {
  private readonly RP_ID = 'keythings.xyz';
  private readonly RP_NAME = 'Keythings Wallet';

  /**
   * Create a hardware-backed credential for wallet storage
   */
  async createHardwareCredential(
    walletId: string,
    options: HardwareSecurityOptions = {}
  ): Promise<PublicKeyCredential> {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    
    const credential = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: {
          name: this.RP_NAME,
          id: this.RP_ID,
        },
        user: {
          id: new TextEncoder().encode(walletId),
          name: walletId,
          displayName: `Wallet ${walletId}`,
        },
        pubKeyCredParams: [
          { alg: -7, type: 'public-key' }, // ES256
          { alg: -257, type: 'public-key' }, // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: options.authenticatorAttachment || 'platform',
          userVerification: options.requireUserVerification ? 'required' : 'preferred',
          residentKey: 'required',
        },
        timeout: options.timeout || 60000,
        attestation: 'direct',
      },
    });

    if (!(credential instanceof PublicKeyCredential)) {
      throw new Error('Failed to create hardware credential');
    }

    return credential;
  }

  /**
   * Use hardware credential to encrypt/decrypt wallet data
   */
  async encryptWithHardware(
    credentialId: string,
    data: Uint8Array,
    options: HardwareSecurityOptions = {}
  ): Promise<Uint8Array> {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [{
          id: new TextEncoder().encode(credentialId),
          type: 'public-key',
        }],
        userVerification: options.requireUserVerification ? 'required' : 'preferred',
        timeout: options.timeout || 60000,
      },
    });

    if (!(assertion instanceof PublicKeyCredential)) {
      throw new Error('Hardware authentication failed');
    }

    // Use the hardware-generated signature as encryption key material
    const response = assertion.response as AuthenticatorAssertionResponse;
    const signature = new Uint8Array(response.signature);
    const key = await crypto.subtle.importKey(
      'raw',
      signature.buffer.slice(0, 32), // Use first 32 bytes
      { name: 'AES-GCM' },
      false,
      ['encrypt', 'decrypt']
    );

    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encryptedData = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      toExactArrayBuffer(data)
    );

    // Combine IV and encrypted data
    const result = new Uint8Array(iv.length + encryptedData.byteLength);
    result.set(iv);
    result.set(new Uint8Array(encryptedData), iv.length);

    return result;
  }

  /**
   * Decrypt data using hardware credential
   */
  async decryptWithHardware(
    credentialId: string,
    encryptedData: Uint8Array,
    options: HardwareSecurityOptions = {}
  ): Promise<Uint8Array> {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [{
          id: new TextEncoder().encode(credentialId),
          type: 'public-key',
        }],
        userVerification: options.requireUserVerification ? 'required' : 'preferred',
        timeout: options.timeout || 60000,
      },
    });

    if (!(assertion instanceof PublicKeyCredential)) {
      throw new Error('Hardware authentication failed');
    }

    // Use the hardware-generated signature as decryption key material
    const response = assertion.response as AuthenticatorAssertionResponse;
    const signature = new Uint8Array(response.signature);
    const key = await crypto.subtle.importKey(
      'raw',
      signature.buffer.slice(0, 32), // Use first 32 bytes
      { name: 'AES-GCM' },
      false,
      ['encrypt', 'decrypt']
    );

    // Extract IV and encrypted data
    const iv = encryptedData.slice(0, 12);
    const data = encryptedData.slice(12);

    const decryptedData = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      toExactArrayBuffer(data)
    );

    return new Uint8Array(decryptedData);
  }

  /**
   * Check if hardware security is available
   */
  async isHardwareSecurityAvailable(): Promise<boolean> {
    try {
      return !!(
        navigator.credentials &&
        typeof navigator.credentials.create === 'function' &&
        PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable &&
        await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
      );
    } catch {
      return false;
    }
  }

  /**
   * Get available authenticator types
   */
  async getAvailableAuthenticators(): Promise<{
    platform: boolean;
    crossPlatform: boolean;
    userVerifying: boolean;
  }> {
    const platform = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    const crossPlatform = await PublicKeyCredential.isConditionalMediationAvailable();
    const userVerifying = platform;

    return {
      platform,
      crossPlatform,
      userVerifying,
    };
  }
}

// Export singleton instance
export const hardwareSecurity = new HardwareSecurityManager();

/**
 * Hardware-backed wallet storage functions
 */
export async function storeWalletWithHardware(
  walletId: string,
  seedData: Uint8Array,
  options: HardwareSecurityOptions = {}
): Promise<{ credentialId: string; encryptedData: Uint8Array }> {
  // Create hardware credential
  const credential = await hardwareSecurity.createHardwareCredential(walletId, options);

  const credentialId = new TextDecoder().decode(new Uint8Array(credential.rawId));
  
  // Encrypt data using hardware
  const encryptedData = await hardwareSecurity.encryptWithHardware(
    credentialId,
    seedData,
    options
  );

  return { credentialId, encryptedData };
}

export async function getWalletWithHardware(
  credentialId: string,
  encryptedData: Uint8Array,
  options: HardwareSecurityOptions = {}
): Promise<Uint8Array> {
  return await hardwareSecurity.decryptWithHardware(
    credentialId,
    encryptedData,
    options
  );
}

export async function isHardwareSecuritySupported(): Promise<boolean> {
  return await hardwareSecurity.isHardwareSecurityAvailable();
}

export async function getHardwareSecurityInfo(): Promise<{
  available: boolean;
  authenticators: {
    platform: boolean;
    crossPlatform: boolean;
    userVerifying: boolean;
  };
}> {
  const available = await hardwareSecurity.isHardwareSecurityAvailable();
  const authenticators = await hardwareSecurity.getAvailableAuthenticators();

  return {
    available,
    authenticators,
  };
}
