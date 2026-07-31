/**
 * The same tokens as tokens.css, for code that cannot read CSS — the Chrome
 * Web Store asset generators, OpenGraph image routes, and anything drawing to
 * a canvas. Keep the two files in step.
 */

export const colors = {
	teal: '#2ED3B7',
	blue: '#3FA9F5',
	indigo: '#4A6CF7',
	purple: '#7B5CFF',
	bg: '#0B0F14',
	surface: '#121826',
	text: '#EDEDED',
	textMuted: '#A0A0A0',
	border: 'rgb(255 255 255 / 9%)'
};

/** Left-to-right, matching the mark. */
export const gradient = `linear-gradient(90deg, ${colors.teal}, ${colors.blue}, ${colors.purple})`;

export const gradientStops = [colors.teal, colors.blue, colors.purple];

export const typography = {
	sans: 'Roboto, system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif',
	mono: '"Roboto Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
	weights: { regular: 400, medium: 500, bold: 700, black: 900 },
	sizes: {
		display: '3.875rem',
		h2: '2.25rem',
		h3: '1.375rem',
		body: '1.0625rem',
		eyebrow: '0.8125rem'
	},
	tracking: { tight: '-0.025em', eyebrow: '0.15em' },
	leading: { display: 1.07, body: 1.6 }
};

/** Paths are relative to this package. */
export const assets = {
	lockup: './assets/keythings-logo.png',
	mark: './assets/keythings-mark.png'
};

export default { colors, gradient, gradientStops, typography, assets };
