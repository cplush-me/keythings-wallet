/**
 * Test wallet data for E2E tests
 * 
 * Contains known test mnemonics with their expected addresses
 * for consistent testing of wallet creation, import, and unlock flows.
 */

export const TEST_WALLETS = {
  /**
   * Primary test wallet for most E2E tests
   */
  PRIMARY: {
    mnemonic:
      'thought feel upon cancel parade addict mirror scan believe slender sponsor copper fame daring quantum vintage oblige letter renew raw pass gym leaf unable',
    // Expected address derived from this mnemonic using the KeetaNet SDK
    // This is a well-known test mnemonic from BIP39 spec
    expectedAddress: 'keeta_aabnbni4wzpbxcsbdwffi3bsbtso4dftgwhixafwkgcwigvs6cwwznrb3qnmqxa',
    password: 'TestPassword123!@#',
    name: 'E2E Test Wallet',
  },
  
  /**
   * Secondary test wallet for multi-wallet scenarios
   */
  SECONDARY: {
    mnemonic:
      'exclude eagle tool skull hammer ship flame leopard wrap common marine sunset fold cute amount number dragon much dial update zone crystal annual eternal',
    expectedAddress: 'keeta_aabkezxcn33inlqzx5saospsjemulu67lgi3yh7asy4wcvk75ag2djyigsfdrrq',
    password: 'SecondaryPass456!@#',
    name: 'E2E Test Wallet 2',
  },
  
} as const;

/**
 * Test passwords for various scenarios
 */
export const TEST_PASSWORDS = {
  VALID_STRONG: 'ValidStrongPassword123!@#',
  VALID_MEDIUM: 'MediumPass123!',
  WEAK: 'weak',
  INCORRECT: 'WrongPassword456',
} as const;

/**
 * Auto-lock timeout values for testing (in minutes)
 */
export const TEST_LOCK_TIMEOUTS = {
  SHORT: 1,
  MEDIUM: 5,
  LONG: 60,
} as const;

/**
 * Delays and timeouts for E2E tests
 */
export const TEST_TIMEOUTS = {
  WALLET_CREATION: 10000, // 10 seconds
  WALLET_IMPORT: 30000,
  WALLET_UNLOCK: 5000,
  AUTO_LOCK: 65000, // 65 seconds (for 1-minute auto-lock + buffer)
  ANIMATION: 1000, // Panel transitions
  NETWORK_REQUEST: 5000,
  TRANSACTION_SEND: 15000, // Transaction submission
  TRANSACTION_CONFIRM: 5000, // Confirmation screen
} as const;


