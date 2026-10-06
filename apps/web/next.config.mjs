/** @type {import('next').NextConfig} */
const nextConfig = {
	// Static export for Cloudflare (Workers static assets / Pages) — the app
	// is fully client-side (no route handlers, no server actions). The /docs
	// redirects moved to public/_redirects; the security headers to
	// public/_headers (next.config headers()/redirects() are not supported
	// with output: 'export').
	// next/image without the optimizer: /_next/image doesn't exist on static
	// hosting; unoptimized emits the raw file paths.
	output: 'export',
	images: { unoptimized: true }
};

export default nextConfig;
