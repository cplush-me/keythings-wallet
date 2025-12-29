interface ImportMetaEnv {
	readonly DEV: boolean;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}

declare module '*.svg?url' {
	const src: string;
	export default src;
}

declare global {
	interface Window {
		keeta?: unknown;
	}
}
