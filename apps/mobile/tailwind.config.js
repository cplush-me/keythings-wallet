/** @type {import('tailwindcss').Config} */
module.exports = {
	// NOTE: Update this to include the paths to all of your component files.
	content: [
		"./app/**/*.{js,jsx,ts,tsx}",
		"./components/**/*.{js,jsx,ts,tsx}",
		"./lib/**/*.{js,jsx,ts,tsx}",
		"../../packages/mobile-ui/**/*.{js,jsx,ts,tsx}"
	],
	presets: [require("nativewind/preset")],
	theme: {
		extend: {
			colors: {
				// Keythings brand colors
				brand: {
					50: '#f0fdf4',
					100: '#dcfce7',
					200: '#bbf7d0',
					300: '#86efac',
					400: '#4ade80',
					500: '#22c55e',
					600: '#16a34a',
					700: '#15803d',
					800: '#166534',
					900: '#14532d',
					950: '#052e16'
				},
				// Dark theme background colors
				background: {
					DEFAULT: '#0a0a0a',
					secondary: '#141414',
					tertiary: '#1f1f1f',
					elevated: '#262626'
				},
				// Text colors
				foreground: {
					DEFAULT: '#fafafa',
					muted: '#a1a1aa',
					subtle: '#71717a'
				},
				// Border colors
				border: {
					DEFAULT: '#27272a',
					muted: '#3f3f46'
				},
				// Accent colors for wallet actions
				success: '#22c55e',
				warning: '#f59e0b',
				error: '#ef4444',
				info: '#3b82f6'
			},
			fontFamily: {
				sans: ['Inter', 'system-ui', 'sans-serif'],
				mono: ['JetBrains Mono', 'monospace']
			},
			borderRadius: {
				'2xl': '1rem',
				'3xl': '1.5rem',
				'4xl': '2rem'
			},
			animation: {
				'fade-in': 'fadeIn 0.3s ease-out',
				'slide-up': 'slideUp 0.3s ease-out',
				'scale-in': 'scaleIn 0.2s ease-out'
			}
		}
	},
	plugins: []
};
