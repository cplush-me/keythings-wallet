import { encodeBase64 } from './base64';
import type { TokenMetadataV2 } from '~/types/token';

/**
 * Canonical metadata character limit enforced by the Keeta blockchain.
 * Applies to the base64-encoded metadata string stored on-chain.
 */
export const METADATA_CHAR_LIMIT = 5464;

/**
 * Calculate the base64 length of a TokenMetadataV2 payload.
 */
export function calculateMetadataSize(metadata: TokenMetadataV2): number {
	const metadataJson = JSON.stringify(metadata);
	return(encodeBase64(metadataJson).length);
}

/**
 * Determine if a metadata payload fits within the on-chain limit.
 */
export function metadataFits(metadata: TokenMetadataV2): {
	size: number;
	remaining: number;
	fits: boolean;
} {
	const size = calculateMetadataSize(metadata);
	const remaining = METADATA_CHAR_LIMIT - size;
	return({
		size,
		remaining,
		fits: remaining >= 0
	});
}

/**
 * Calculate the effective icon budget (in characters) based on the current metadata fields.
 * Uses an empty raster icon as the baseline to account for key overhead.
 */
export function calculateIconBudget(
	metadataBase: Omit<TokenMetadataV2, 'icon' | 'iconSvg' | 'iconType'>
): number {
	const sizeWithEmptyIcon = calculateMetadataSize({
		...metadataBase,
		icon: '',
		iconType: 'image/webp'
	});

	return(Math.max(0, METADATA_CHAR_LIMIT - sizeWithEmptyIcon));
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
	const metadata: TokenMetadataV2 = {
		...metadataBase,
		...(icon?.format === 'svg'
			? { iconSvg: icon.data }
			: icon
				? { icon: icon.data, iconType: icon.iconType ?? 'image/webp' }
				: {})
	};

	const size = calculateMetadataSize(metadata);
	const remaining = METADATA_CHAR_LIMIT - size;

	return({
		metadata,
		size,
		remaining,
		fits: remaining >= 0
	});
}
