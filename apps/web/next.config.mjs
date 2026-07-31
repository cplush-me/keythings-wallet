/** @type {import('next').NextConfig} */
const nextConfig = {
	async redirects() {
		// Docs live at docs.keythings.xyz. Keeping /docs on this domain means
		// links printed in the extension, the store listing and the README all
		// keep working no matter which host they point at.
		return [
			{ source: '/docs', destination: 'https://docs.keythings.xyz', permanent: true },
			{ source: '/docs/:path*', destination: 'https://docs.keythings.xyz/:path*', permanent: true }
		];
	},
	async headers() {
		return [
			{
				source: '/:path*',
				headers: [
					{ key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
					{ key: 'X-Content-Type-Options', value: 'nosniff' },
					{ key: 'X-Frame-Options', value: 'SAMEORIGIN' },
					{
						key: 'Permissions-Policy',
						value: 'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()'
					}
				]
			}
		];
	}
};

export default nextConfig;
