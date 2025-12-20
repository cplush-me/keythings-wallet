/**
 * Type declarations for static file imports
 */

// Image file imports
declare module '*.png' {
	const value: string;
	export default value;
}

declare module '*.PNG' {
	const value: string;
	export default value;
}

declare module '*.jpg' {
	const value: string;
	export default value;
}

declare module '*.jpeg' {
	const value: string;
	export default value;
}

declare module '*.svg' {
	const value: string;
	export default value;
}

declare module '*.gif' {
	const value: string;
	export default value;
}

declare module '*.webp' {
	const value: string;
	export default value;
}

declare module '*.ico' {
	const value: string;
	export default value;
}

// Video file imports
declare module '*.mp4' {
	const value: string;
	export default value;
}

declare module '*.webm' {
	const value: string;
	export default value;
}

// Vite-style inline asset imports (e.g., `some-image.jpg?inline`)
declare module '*?inline' {
	const value: string;
	export default value;
}

declare module '*.css' {
	const value: string;
	export default value;
}
