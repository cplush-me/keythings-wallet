/** @type {import('next').NextConfig} */
const nextConfig = {
	experimental: {
		browserDebugInfoInTerminal: true
	},
	// Static export for Cloudflare (Workers static assets / Pages) — the docs
	// are fully static. The security headers moved to public/_headers.
	output: 'export',
	// next/image without the optimizer: /_next/image doesn't exist on
	// static hosting (Workers assets/Pages); unoptimized emits raw paths.
	images: { unoptimized: true }
};

export default nextConfig;
