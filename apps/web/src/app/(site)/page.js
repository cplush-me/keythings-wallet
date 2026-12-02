import Image from 'next/image';
import Link from 'next/link';
import { ArrowUpRight, Download } from 'lucide-react';
import PointerSpotlight from './pointer-spotlight';
import Reveal from './reveal';
import { features, links, screens } from './site';

const [hero, ...rest] = screens;

function Wordmark({ className = '' }) {
	// One text node: a flex gap here would open a space inside "Keythings".
	return (
		<span className={`font-black tracking-tight ${className}`}>
			<span className="kt-gradient-text">Key</span>
			<span className="text-text">things</span>
		</span>
	);
}

function InstallButton({ className = '' }) {
	return (
		<a
			href={links.install}
			className={`inline-flex items-center gap-2 rounded-full px-6 py-3 font-medium text-ink shadow-[0_10px_30px_-8px_rgba(63,169,245,0.55)] transition-all hover:-translate-y-0.5 hover:shadow-[0_16px_40px_-10px_rgba(63,169,245,0.7)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--kt-ring)] ${className}`}
			style={{ backgroundImage: 'var(--kt-gradient)' }}
		>
			<Download size={18} aria-hidden="true" />
			Install on Chrome
		</a>
	);
}

function GhostLink({ href, children }) {
	return (
		<Link
			href={href}
			className="inline-flex items-center gap-1.5 rounded-full border border-hairline px-6 py-3 font-medium text-text transition-all hover:-translate-y-0.5 hover:border-[var(--kt-blue)] hover:bg-white/[0.03]"
		>
			{children}
			<ArrowUpRight size={16} aria-hidden="true" />
		</Link>
	);
}

function Device({ src, alt, priority = false }) {
	return (
		<div className="device w-full max-w-[320px]">
			<div className="device-shell">
				<Image src={src} alt={alt} width={360} height={600} priority={priority} />
			</div>
		</div>
	);
}

export default function Home() {
	return (
		<div className="relative min-h-dvh">
			<PointerSpotlight />
			<header className="relative z-20 mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
				<Link href="/" className="flex items-center gap-3" aria-label="Keythings Wallet home">
					<Image src="/keythings-mark.png" alt="" width={38} height={38} className="h-9 w-9" />
					<Wordmark className="text-lg" />
				</Link>
				<nav className="flex items-center gap-7 text-sm">
					<Link href={links.docs} className="text-muted transition-colors hover:text-text">
						Docs
					</Link>
					<a href={links.x} className="text-muted transition-colors hover:text-text">
						Updates
					</a>
				</nav>
			</header>

			<main className="relative z-10">
				{/*
				 * Hero. Two deliberate exceptions to the rest of the page:
				 * it is not a snap target (snapping it to the top on load would
				 * scroll the header out of view), and its content is not revealed
				 * on scroll — above-the-fold copy has to be fully painted at rest.
				 */}
				<section className="hero-glow grid-backdrop relative flex min-h-[calc(100dvh-5.5rem)] items-center overflow-hidden">
					<div className="relative z-10 mx-auto grid max-w-6xl items-center gap-14 px-6 py-16 md:grid-cols-2">
						<div>
							<p className="mb-6 inline-flex items-center gap-2 rounded-full border border-hairline px-4 py-1.5 text-xs font-medium uppercase tracking-[0.15em] text-muted">
								Keeta native · Chrome extension
							</p>
							<h1 className="text-[2.75rem] font-black leading-[1.05] tracking-tight md:text-[3.6rem]">
								The Keeta Network wallet built for{' '}
								<span className="kt-gradient-text">peace of mind</span>
							</h1>
							<p className="mt-7 max-w-xl text-lg leading-relaxed text-muted">
								Manage your assets and connect to Keeta-powered dApps without giving up control of your
								keys. Everything is encrypted on your device, and nothing is signed until you approve it.
							</p>
							<div className="mt-9 flex flex-wrap items-center gap-4">
								<InstallButton />
								<GhostLink href={links.docs}>Read the docs</GhostLink>
							</div>
						</div>
						<div className="flex justify-center md:justify-end">
							<Device src={hero.src} alt={hero.alt} priority />
						</div>
					</div>
				</section>

				{/* One panel per screen, each snapping into place as it arrives */}
				{rest.map((screen, index) => (
					<section
						key={screen.src}
						className="panel-glow grid-backdrop snap-panel relative flex min-h-dvh items-center overflow-hidden"
						style={{ '--panel-x': index % 2 === 1 ? '30%' : '70%' }}
					>
						<div
							className={`relative z-10 mx-auto grid max-w-6xl items-center gap-12 px-6 py-16 md:grid-cols-2 ${
								index % 2 === 1 ? 'md:[&>*:first-child]:order-2' : ''
							}`}
						>
							<div>
								<Reveal>
									<h2 className="text-3xl font-black tracking-tight md:text-[2.6rem] md:leading-[1.1]">
										{screen.title}
									</h2>
								</Reveal>
								<Reveal delay={90}>
									<div className="kt-rule my-6 h-1 w-20" />
								</Reveal>
								<Reveal delay={150}>
									<p className="max-w-lg text-lg leading-relaxed text-muted">{screen.body}</p>
								</Reveal>
							</div>
							<Reveal delay={120} className="flex justify-center">
								<Device src={screen.src} alt={screen.alt} />
							</Reveal>
						</div>
					</section>
				))}

				{/* What you get */}
				<section className="panel-glow grid-backdrop snap-panel relative flex min-h-dvh items-center overflow-hidden">
					<div className="relative z-10 mx-auto w-full max-w-6xl px-6 py-16">
						<Reveal>
							<h2 className="text-3xl font-black tracking-tight md:text-[2.6rem]">Built to be trusted</h2>
						</Reveal>
						<Reveal delay={80}>
							<div className="kt-rule my-6 h-1 w-20" />
						</Reveal>
						<div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
							{features.map((feature, index) => (
								<Reveal key={feature.title} delay={index * 70}>
									<div className="h-full rounded-2xl border border-hairline bg-white/[0.02] p-6 transition-colors hover:border-white/15 hover:bg-white/[0.04]">
										<h3 className="text-lg font-bold">{feature.title}</h3>
										<p className="mt-3 leading-relaxed text-muted">{feature.body}</p>
									</div>
								</Reveal>
							))}
						</div>
					</div>
				</section>

				{/* Closing call to action */}
				<section className="hero-glow snap-panel relative flex min-h-[70dvh] items-center overflow-hidden">
					<div className="relative z-10 mx-auto max-w-3xl px-6 py-16 text-center">
						<Reveal>
							<h2 className="text-3xl font-black tracking-tight md:text-[2.6rem]">
								A non-custodial home for your <span className="kt-gradient-text">Keeta assets</span>
							</h2>
						</Reveal>
						<Reveal delay={90}>
							<p className="mx-auto mt-6 max-w-xl text-lg leading-relaxed text-muted">
								Install the extension, create or import a wallet, and start exploring the Keeta
								ecosystem.
							</p>
						</Reveal>
						<Reveal delay={170}>
							<div className="mt-9 flex flex-wrap justify-center gap-4">
								<InstallButton />
								<GhostLink href={links.gettingStarted}>Getting started</GhostLink>
							</div>
						</Reveal>
					</div>
				</section>
			</main>

			<footer className="relative z-10">
				<div className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-12 sm:flex-row sm:items-start sm:justify-between">
					<div>
						<div className="flex items-center gap-3">
							<Image src="/keythings-mark.png" alt="" width={34} height={34} className="h-8 w-8" />
							<Wordmark className="text-base" />
						</div>
						<p className="mt-4 max-w-sm text-sm leading-relaxed text-muted">
							Community-maintained and not an official product of the Keeta Network team. No third-party
							security audit has been completed.
						</p>
					</div>
					<nav className="grid grid-cols-2 gap-x-12 gap-y-3 text-sm">
						<Link href={links.gettingStarted} className="text-muted transition-colors hover:text-text">
							Getting started
						</Link>
						<Link href={links.integration} className="text-muted transition-colors hover:text-text">
							Integration guide
						</Link>
						<Link href={links.apiReference} className="text-muted transition-colors hover:text-text">
							API reference
						</Link>
						<a href={links.install} className="text-muted transition-colors hover:text-text">
							Chrome Web Store
						</a>
						<a href={links.x} className="text-muted transition-colors hover:text-text">
							Updates on X
						</a>
						<a href={links.email} className="text-muted transition-colors hover:text-text">
							Contact
						</a>
					</nav>
				</div>
			</footer>
		</div>
	);
}
