module.exports = {
	content: [
		'./apps/extension/src/**/*.{html,js,ts,jsx,tsx}',
		'./packages/extension-ui/src/**/*.{html,js,ts,jsx,tsx}'
	],
	safelist: [
		'text-danger',
		'text-success',
		'text-warning',
		'text-accent',
		'text-muted',
		'text-text',
		'min-h-10'
	],
	theme: {
		extend: {
			colors: {
				bg: 'var(--bg)',
				surface: 'var(--surface)',
				text: 'var(--text)',
				muted: 'var(--text-muted)',
				accent: 'var(--accent)',
				'accent-soft': 'var(--accent-soft)',
				danger: 'var(--danger)',
				warning: 'var(--warning)',
				success: 'var(--success)',
				border: 'var(--border)',
				glass: {
					bg: 'var(--glass-bg)',
					border: 'var(--glass-border)',
					overlay: 'var(--glass-overlay)',
					surface: 'var(--surface-glass)'
				},
				primary: {
					DEFAULT: 'var(--accent)',
					foreground: 'var(--bg)'
				},
				input: 'var(--border-mid)',
				ring: 'var(--accent)'
			},
			borderRadius: {
				xs: 'var(--radius-xs)',
				sm: 'var(--radius-sm)',
				md: 'var(--radius-md)',
				pill: 'var(--radius-pill)'
			},
			spacing: {
				xs: 'var(--spacing-xs)',
				sm: 'var(--spacing-sm)',
				md: 'var(--spacing-md)',
				lg: 'var(--spacing-lg)',
				xl: 'var(--spacing-xl)'
			},
			boxShadow: {
				sm: 'var(--shadow-sm)',
				md: 'var(--shadow-md)',
				lg: 'var(--shadow-lg)'
			},
			fontFamily: {
				sans: 'var(--font-sans)',
				mono: 'var(--font-mono)'
			}
		}
	},
	plugins: []
};


