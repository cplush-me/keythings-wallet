import { encodeBase64 } from '../utils/base64.js';

export const METADATA_CHAR_LIMIT = 5464;

type IconInput =
	| { format: 'svg'; data: string }
	| { format: 'raster'; data: string; iconType?: string };

export function calculateMetadataSize(metadata: unknown): number {
	const metadataJson = JSON.stringify(metadata);
	return (encodeBase64(metadataJson).length);
}

export function metadataFits(metadata: unknown): {
	size: number;
	remaining: number;
	fits: boolean;
} {
	const size = calculateMetadataSize(metadata);
	const remaining = METADATA_CHAR_LIMIT - size;
	return ({
		size,
		remaining,
		fits: remaining >= 0
	});
}

export function calculateIconBudget(metadataBase: { [key: string]: unknown }): number {
	const sizeWithEmptyIcon = calculateMetadataSize({
		...metadataBase,
		icon: '',
		iconType: 'image/webp'
	});

	return (Math.max(0, METADATA_CHAR_LIMIT - sizeWithEmptyIcon));
}

export function buildMetadataWithIcon<T extends { [key: string]: unknown }>(
	metadataBase: T,
	icon?: IconInput
): {
		metadata: T & { [key: string]: unknown };
		size: number;
		remaining: number;
		fits: boolean;
	} {
	const iconFields: { [key: string]: unknown } = (() => {
		if (!icon) {
			return ({});
		}
		if (icon.format === 'svg') {
			return ({ iconSvg: icon.data });
		}
		return ({ icon: icon.data, iconType: icon.iconType ?? 'image/webp' });
	})();

	const metadata = {
		...metadataBase,
		...iconFields
	};

	const size = calculateMetadataSize(metadata);
	const remaining = METADATA_CHAR_LIMIT - size;

	return ({
		metadata,
		size,
		remaining,
		fits: remaining >= 0
	});
}
