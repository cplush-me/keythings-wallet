import React from 'react';

import keythingsLogo from '../../../../../icons/keythings-logo.png';

/**
 * Animated Keythings Wallet logo.
 *
 * Layered build animation over the transparent brand PNG: ghost silhouette,
 * key ignition, K+wallet slide, wallet click pulse, glow sweep, wordmark
 * reveal, then a hold on the untouched source image (the resting frame is
 * pixel-identical to icons/keythings-logo.png). Timeline and layer geometry
 * are documented in icons/brand/README.md; keep this component in sync with
 * icons/brand/keythings-logo.lottie.json when the choreography changes.
 *
 * - `full`: whole lockup including the "Keythings WALLET" wordmark.
 * - `mark`: the K mark only, cropped square-ish for avatar slots.
 */
interface AnimatedKeythingsLogoProps {
	variant?: 'full' | 'mark';
	className?: string;
	'aria-label'?: string;
}

export const AnimatedKeythingsLogo: React.FC<AnimatedKeythingsLogoProps> = ({
	variant = 'full',
	className = '',
	'aria-label': ariaLabel = 'Keythings Wallet logo'
}) => {
	const stack = (
		<div className="klogo-stack" style={{ '--klogo-src': `url(${keythingsLogo})` } as React.CSSProperties}>
			<div className="klogo-layer klogo-ghost" />
			<div className="klogo-key-glow">
				<div className="klogo-key-glow-src" />
			</div>
			<div className="klogo-layer klogo-kleg" />
			<div className="klogo-layer klogo-key" />
			<div className="klogo-layer klogo-wallet" />
			<div className="klogo-layer klogo-full" />
			<div className="klogo-layer klogo-name" />
			<div className="klogo-layer klogo-sub" />
			<div className="klogo-sweepwrap">
				<div className="klogo-sweepbar" />
			</div>
		</div>
	);

	return (
		<div
			className={`klogo klogo--${variant} ${className}`.trim()}
			role="img"
			aria-label={ariaLabel}
		>
			{variant === 'mark' ? <div className="klogo-crop">{stack}</div> : stack}
		</div>
	);
};

export default AnimatedKeythingsLogo;
