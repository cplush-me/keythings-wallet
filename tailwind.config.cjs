module.exports = {
	darkMode: ['class'],
	corePlugins: {
		preflight: false
	},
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
				// Existing custom colors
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
				// shadcn semantic colors
				background: 'var(--bg)',
				foreground: 'var(--text)',
				card: {
					DEFAULT: 'var(--surface)',
					foreground: 'var(--text)'
				},
				popover: {
					DEFAULT: 'var(--surface)',
					foreground: 'var(--text)'
				},
				primary: {
					DEFAULT: 'var(--accent)',
					foreground: 'var(--bg)'
				},
				secondary: {
					DEFAULT: 'var(--surface-glass)',
					foreground: 'var(--text)'
				},
				'muted-foreground': 'var(--text-muted)',
				destructive: {
					DEFAULT: 'var(--danger)',
					foreground: 'var(--text)'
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
			},
			keyframes: {
				'accordion-down': {
					from: { height: '0' },
					to: { height: 'var(--radix-accordion-content-height)' }
				},
				'accordion-up': {
					from: { height: 'var(--radix-accordion-content-height)' },
					to: { height: '0' }
				}
			},
			animation: {
				'accordion-down': 'accordion-down 0.2s ease-out',
				'accordion-up': 'accordion-up 0.2s ease-out'
			}
		}
	},
	plugins: [require('tailwindcss-animate')]
};



