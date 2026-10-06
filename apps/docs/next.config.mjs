/** @type {import('next').NextConfig} */
const nextConfig = {
	experimental: {
		browserDebugInfoInTerminal: true
	},
	// Static export for Cloudflare (Workers static assets / Pages) — the docs
	// are fully static. The security headers moved to public/_headers.
	output: 'export'
};

export default nextConfig;
