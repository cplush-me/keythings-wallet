import {
	calculateMetadataSize as calculateMetadataSizeCore,
	metadataFits as metadataFitsCore,
	calculateIconBudget as calculateIconBudgetCore,
	buildMetadataWithIcon as buildMetadataWithIconCore
} from '@keetanetwork/wallet-core';
import type { TokenMetadataV2 } from '~/types/token';

/**
 * Canonical metadata character limit enforced by the Keeta blockchain.
 * Applies to the base64-encoded metadata string stored on-chain.
 */
export { METADATA_CHAR_LIMIT } from '@keetanetwork/wallet-core';

/**
 * Calculate the base64 length of a TokenMetadataV2 payload.
 */
export function calculateMetadataSize(metadata: TokenMetadataV2): number {
	return (calculateMetadataSizeCore(metadata));
}

/**
 * Determine if a metadata payload fits within the on-chain limit.
 */
export function metadataFits(metadata: TokenMetadataV2): {
	size: number;
	remaining: number;
	fits: boolean;
} {
	return (metadataFitsCore(metadata));
}

/**
 * Calculate the effective icon budget (in characters) based on the current metadata fields.
 * Uses an empty raster icon as the baseline to account for key overhead.
 */
export function calculateIconBudget(
	metadataBase: Omit<TokenMetadataV2, 'icon' | 'iconSvg' | 'iconType'>
): number {
	const isObject = (v: unknown): v is { [key: string]: unknown } => typeof v === 'object' && v !== null;
	if (isObject(metadataBase)) {
		return (calculateIconBudgetCore(metadataBase));
	}
	return (0);
}

/**
 * Build a metadata payload with a candidate icon and report whether it fits.
 */
export function buildMetadataWithIcon(
	metadataBase: Omit<TokenMetadataV2, 'icon' | 'iconSvg' | 'iconType'>,
	icon?: { format: 'svg'; data: string } | { format: 'raster'; data: string; iconType?: string }
): {
		metadata: TokenMetadataV2;
		size: number;
		remaining: number;
		fits: boolean;
	} {
	const isObject = (v: unknown): v is { [key: string]: unknown } => typeof v === 'object' && v !== null;

	if (isObject(metadataBase)) {
		const result = buildMetadataWithIconCore(
			metadataBase,
			icon
		);

		const isResult = (v: unknown): v is { metadata: TokenMetadataV2; size: number; remaining: number; fits: boolean } => true;

		if (isResult(result)) {
			return (result);
		}
	}

	throw (new Error('Invalid metadata base or result'));
}
