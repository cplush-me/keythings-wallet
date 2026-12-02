'use client';

import { useEffect } from 'react';

/**
 * A soft light that follows the pointer.
 *
 * Writes the pointer position to two custom properties and lets CSS paint the
 * gradient, so React never re-renders on mouse move. Updates are coalesced
 * into one animation frame, and the listener is passive so it cannot delay
 * scrolling.
 *
 * Skipped entirely on coarse pointers (there is no cursor to follow) and under
 * prefers-reduced-motion. The class is what switches the light on, so if this
 * never runs the page is simply unlit rather than broken.
 */
export default function PointerSpotlight() {
	useEffect(() => {
		const root = document.documentElement;
		const fine = window.matchMedia('(pointer: fine)');
		const still = window.matchMedia('(prefers-reduced-motion: reduce)');

		if (!fine.matches || still.matches) {
			return;
		}

		let frame = 0;
		let x = 50;
		let y = 35;

		const paint = () => {
			frame = 0;
			root.style.setProperty('--mx', `${x}%`);
			root.style.setProperty('--my', `${y}%`);
		};

		const onMove = (event) => {
			x = (event.clientX / window.innerWidth) * 100;
			y = (event.clientY / window.innerHeight) * 100;
			if (!frame) {
				frame = window.requestAnimationFrame(paint);
			}
		};

		root.classList.add('has-spotlight');
		window.addEventListener('pointermove', onMove, { passive: true });

		return () => {
			window.removeEventListener('pointermove', onMove);
			if (frame) {
				window.cancelAnimationFrame(frame);
			}
			root.classList.remove('has-spotlight');
		};
	}, []);

	return <div className="pointer-spotlight" aria-hidden="true" />;
}
