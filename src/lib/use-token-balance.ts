/**
 * Token Balance Hook
 * Provides consistent token balance and amount formatting across components
 * Single source of truth for token display logic
 */

import { useCallback } from 'react';
import { formatTokenAmountWithCommas } from './keeta-amount-utils';
import type { TokenFieldType } from './token-service';
import { secureLogger } from './secure-logger';

export interface TokenBalanceInfo {
  amount: bigint;
  decimalPlaces: number;
  fieldType: TokenFieldType;
  ticker: string;
}

/**
 * Hook for formatting token balances consistently
 * Use this hook in any component that needs to display token amounts
 */
export function useTokenBalance() {
  /**
   * Format a token balance/amount for display
   * @param amount - Raw bigint amount from blockchain
   * @param decimalPlaces - Number of decimal places
   * @param fieldType - 'decimalPlaces' or 'decimalPlaces'
   * @param ticker - Token ticker/symbol (optional, for logging purposes)
   * @returns Formatted string with commas and proper decimal handling
   */
  const formatBalance = useCallback((
    amount: bigint,
    decimalPlaces: number = 0,
    fieldType: TokenFieldType = 'decimalPlaces',
    ticker?: string
  ): string => {
    try {
      return(formatTokenAmountWithCommas(amount, decimalPlaces, fieldType));
    } catch (error) {
      secureLogger.warn(
        `Failed to format token balance${ticker ? ` for ${ticker}` : ''}`,
        error
      );
      return('0');
    }
  }, []);

  /**
   * Format a token balance using TokenBalanceInfo object
   * @param info - Token balance information
   * @returns Formatted string with commas and proper decimal handling
   */
  const formatBalanceFromInfo = useCallback((info: TokenBalanceInfo): string => {
    return(formatBalance(info.amount, info.decimalPlaces, info.fieldType, info.ticker));
  }, [formatBalance]);

  return({
    formatBalance,
    formatBalanceFromInfo
  });
}

