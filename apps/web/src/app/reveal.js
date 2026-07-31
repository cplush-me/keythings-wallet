/**
 * Reveals its children as they scroll into view.
 *
 * Implemented with a CSS scroll-driven animation rather than an
 * IntersectionObserver: no client component, no hydration cost, and the
 * animation is driven by the compositor so it stays smooth alongside scroll
 * snapping. Browsers without `animation-timeline` simply render the content,
 * which is the correct fallback — copy is worth more than the flourish.
 *
 * `delay` staggers siblings by pushing the start of the animation range.
 */
export default function Reveal({ children, delay = 0, className = '' }) {
	return (
		<div className={`reveal ${className}`} style={{ '--reveal-stagger': `${delay / 40}%` }}>
			{children}
		</div>
	);
}
