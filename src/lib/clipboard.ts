import { recordSecurityEvent } from './security-events';

/**
 * Secure Clipboard Management for Sensitive Data
 * 
 * Implements automatic clipboard clearing to minimize exposure window for
 * sensitive information like recovery phrases and private keys.
 * 
 * Security considerations:
 * - 5-second timeout balances usability with security
 * - Clipboard managers may persist data beyond our control
 * - Users should be warned about clipboard risks
 * 
 * Best practices:
 * - Only use for essential copy operations (recovery phrases)
 * - Display prominent warnings to users about clipboard risks
 * - Consider alternatives like QR codes or manual transcription
 * 
 * @see OWASP Cryptographic Storage Cheat Sheet
 */

/**
 * Default clipboard clear delay: 5 seconds
 * 
 * Reduced from 15s to 5s based on security audit recommendations.
 * This minimizes the window of exposure for sensitive data while still
 * allowing users reasonable time to paste the content.
 * 
 * Rationale:
 * - 5 seconds is sufficient for typical paste operations
 * - Reduces risk from clipboard-monitoring malware
 * - Limits exposure to clipboard history/managers
 * - NIST recommends minimizing sensitive data persistence
 */
const DEFAULT_CLEAR_DELAY_MS = 5000;

/**
 * Copy text to clipboard with automatic secure clearing
 * 
 * WARNING: Use only for sensitive data that absolutely must be copied.
 * Consider showing a warning dialog to users about clipboard risks.
 * 
 * @param text - Text to copy (will be automatically cleared after delay)
 * @param options - Optional configuration for clear delay
 * @throws Error if Clipboard API is not available
 * 
 * @example
 * ```typescript
 * // Copy recovery phrase with automatic 5-second clear
 * await copyTextToClipboardSecure(mnemonic);
 * 
 * // Custom timeout (not recommended to exceed 5s for sensitive data)
 * await copyTextToClipboardSecure(seed, { clearDelayMs: 3000 });
 * ```
 */
type ClipboardCopyOptions = {
  clearDelayMs?: number;
  onClearFailure?: (error: unknown) => void;
};

export async function copyTextToClipboardSecure(
  text: string,
  options?: ClipboardCopyOptions,
): Promise<void> {
  if (!text) {
    return;
  }

  if (!navigator?.clipboard?.writeText) {
    throw new Error('Clipboard API is not available');
  }

  // Copy sensitive data to clipboard
  await navigator.clipboard.writeText(text);

  // Get configured clear delay (default: 5 seconds)
  const delay = options?.clearDelayMs ?? DEFAULT_CLEAR_DELAY_MS;
  
  // If delay is 0 or negative, skip automatic clearing
  if (delay <= 0) {
    return;
  }

  // Schedule automatic clipboard clearing
  setTimeout(async () => {
    try {
      // Verify clipboard API is still available
      if (!navigator?.clipboard?.writeText) {
        return;
      }

      // Clear clipboard by writing empty string
      // Note: Some clipboard managers may retain history
      await navigator.clipboard.writeText('');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : typeof error === 'string' ? error : 'unknown';
      void recordSecurityEvent('clipboard-clear-failed', { message });
      if (process.env.NODE_ENV !== 'production') {
        // Silently ignore clipboard clear errors in development
      }
      try {
        options?.onClearFailure?.(error);
      } catch {
        if (process.env.NODE_ENV !== 'production') {
          // Silently ignore callback errors in development
        }
      }
    }
  }, delay);
}

/**
 * Export the clear delay constant for UI display
 * Shows users how long their sensitive data will remain in clipboard
 */
export const CLIPBOARD_CLEAR_DELAY_MS = DEFAULT_CLEAR_DELAY_MS;
