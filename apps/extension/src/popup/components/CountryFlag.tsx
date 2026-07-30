import React from 'react';
import { Country, getFlagSvg, type ISOCountryCode } from '@keetanetwork/currency-info';

/** Twelve stars on a circle. The EU has no ISO 3166-1 entry, so no flag ships for it. */
const EU_FLAG_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="20" viewBox="0 0 28 20" role="img" aria-label="EU flag"><rect width="28" height="20" rx="3" fill="#003399"/><g fill="#FFCC00" transform="translate(14 10)">${Array.from({ length: 12 })
	.map((_, idx) => {
		const angle = (idx * 30 * Math.PI) / 180;
		const x = Math.cos(angle) * 6.2;
		const y = Math.sin(angle) * 6.2;
		return `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="0.9"/>`;
	})
	.join('')}</g></svg>`;

export const EU_FLAG_DATA_URL = `data:image/svg+xml;utf8,${encodeURIComponent(EU_FLAG_SVG)}`;

const toDataUrl = (svg: string): string | null => {
	try {
		return (`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`);
	} catch {
		return (null);
	}
};

/**
 * The country whose flag represents a currency, or 'EU' for the euro.
 *
 * ISO 4217 builds most currency codes from the ISO 3166-1 alpha-2 country code
 * plus a letter for the currency itself — USD → US, JPY → JP, MXN → MX — so the
 * first two characters give the canonical flag directly, and
 * `Country.isCountryCode` rejects the codes where that does not hold.
 *
 * `Country.findByCurrencyCode` is deliberately not used: for USD it returns
 * every country that transacts in dollars, with no notion of a primary one, so
 * it cannot answer "which flag should sit next to USD".
 */
export const currencyFlagCode = (currencyCode: string): ISOCountryCode | 'EU' | null => {
	const normalized = currencyCode.trim().toUpperCase();
	if (normalized === 'EUR') {
		return ('EU');
	}
	const candidate = normalized.slice(0, 2);
	return (Country.isCountryCode(candidate) ? candidate : null);
};

type CountryFlagProps = {
	readonly code: ISOCountryCode;
	readonly size?: number;
};

/**
 * Country flag SVG from @keetanetwork/currency-info, falling back to a code
 * badge when the package has no flag for the code or the fetch fails.
 */
export const CountryFlag: React.FC<CountryFlagProps> = ({ code, size = 20 }) => {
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

	const dataUrl = React.useMemo(
		() => (svgContent === null ? null : toDataUrl(svgContent)),
		[svgContent]
	);

	return (<FlagFrame dataUrl={dataUrl} label={code} size={size} />);
};

type CurrencyFlagProps = {
	/** ISO 4217 code, e.g. USD or EUR. Tickers of fiat-backed tokens match these. */
	readonly code: string;
	readonly size?: number;
};

/**
 * Flag for a currency code. Renders the EU flag for EUR and the issuing
 * country's flag otherwise; falls back to a code badge when neither resolves.
 */
export const CurrencyFlag: React.FC<CurrencyFlagProps> = ({ code, size = 20 }) => {
	const flagCode = currencyFlagCode(code);

	if (flagCode === 'EU') {
		return (<FlagFrame dataUrl={EU_FLAG_DATA_URL} label="EU" size={size} />);
	}
	if (flagCode === null) {
		return (<FlagFrame dataUrl={null} label={code.slice(0, 3).toUpperCase()} size={size} />);
	}
	return (<CountryFlag code={flagCode} size={size} />);
};

type FlagFrameProps = {
	readonly dataUrl: string | null;
	readonly label: string;
	readonly size: number;
};

/** Fixed 4:3 frame so a missing flag does not reflow the row it sits in. */
const FlagFrame: React.FC<FlagFrameProps> = ({ dataUrl, label, size }) => {
	if (dataUrl === null) {
		return (
			<span
				className="certificates-flag-fallback"
				style={{
					display: 'inline-flex',
					alignItems: 'center',
					justifyContent: 'center',
					width: size,
					height: size * 0.75,
					fontSize: 10,
					fontWeight: 600,
					borderRadius: 3,
					flexShrink: 0
				}}
			>
				{label}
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
				flexShrink: 0
			}}
		>
			<img
				src={dataUrl}
				alt={label}
				style={{
					width: '100%',
					height: '100%',
					objectFit: 'cover'
				}}
			/>
		</span>
	);
};
