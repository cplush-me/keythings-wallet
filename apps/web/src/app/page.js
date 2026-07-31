import Image from 'next/image';
import Link from 'next/link';
import { ArrowUpRight, Download } from 'lucide-react';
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
			className={`inline-flex items-center gap-2 rounded-full bg-[var(--kt-gradient)] px-6 py-3 font-medium text-ink transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--kt-ring)] ${className}`}
			style={{ backgroundImage: 'var(--kt-gradient)' }}
		>
			<Download size={18} aria-hidden="true" />
			Install on Chrome
		</a>
	);
}

function Device({ src, alt, priority = false }) {
	return (
		<Image
			src={src}
			alt={alt}
			width={360}
			height={600}
			priority={priority}
			className="device-shadow w-full max-w-[300px] rounded-3xl"
		/>
	);
}

export default function Home() {
	return (
		<div className="min-h-dvh">
			<header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
				<Link href="/" className="flex items-center gap-3" aria-label="Keythings Wallet home">
					<Image src="/keythings-logo.png" alt="" width={40} height={36} className="h-9 w-auto" />
					<Wordmark className="text-lg" />
				</Link>
				<nav className="flex items-center gap-6 text-sm">
					<a href={links.docs} className="text-muted transition-colors hover:text-text">
						Docs
					</a>
					<a href={links.integration} className="hidden text-muted transition-colors hover:text-text sm:inline">
						Integrate
					</a>
					<InstallButton className="hidden px-5 py-2 text-sm sm:inline-flex" />
				</nav>
			</header>

			<main>
				{/* Hero */}
				<section className="hero-glow relative overflow-hidden">
					<div className="mx-auto grid max-w-6xl items-center gap-14 px-6 py-16 md:grid-cols-2 md:py-24">
						<div>
							<p className="mb-5 text-xs font-medium uppercase tracking-[0.15em] text-muted">
								Keeta native · Chrome extension
							</p>
							<h1 className="text-[2.75rem] font-black leading-[1.07] tracking-tight md:text-[3.5rem]">
								The Keeta Network wallet built for peace of mind
							</h1>
							<div className="kt-rule my-7 h-[5px] w-32" />
							<p className="max-w-xl text-lg leading-relaxed text-muted">
								Manage your assets and connect to Keeta-powered dApps without giving up control of your
								keys. Everything is encrypted on your device, and nothing is signed until you approve it.
							</p>
							<div className="mt-9 flex flex-wrap items-center gap-4">
								<InstallButton />
								<a
									href={links.docs}
									className="inline-flex items-center gap-1.5 rounded-full border border-hairline px-6 py-3 font-medium text-text transition-colors hover:border-[var(--kt-blue)]"
								>
									Read the docs
									<ArrowUpRight size={16} aria-hidden="true" />
								</a>
							</div>
						</div>
						<div className="flex justify-center md:justify-end">
							<Device src={hero.src} alt={hero.alt} priority />
						</div>
					</div>
				</section>

				{/* Feature walkthrough, one real screenshot each */}
				<section className="mx-auto max-w-6xl px-6 py-8">
					{rest.map((screen, index) => (
						<div
							key={screen.src}
							className={`grid items-center gap-12 border-t border-hairline py-16 md:grid-cols-2 ${
								index % 2 === 1 ? 'md:[&>*:first-child]:order-2' : ''
							}`}
						>
							<div>
								<h2 className="text-3xl font-black tracking-tight md:text-4xl">{screen.title}</h2>
								<div className="kt-rule my-5 h-1 w-20" />
								<p className="max-w-lg text-lg leading-relaxed text-muted">{screen.body}</p>
							</div>
							<div className="flex justify-center">
								<Device src={screen.src} alt={screen.alt} />
							</div>
						</div>
					))}
				</section>

				{/* What you get */}
				<section className="border-t border-hairline">
					<div className="mx-auto max-w-6xl px-6 py-20">
						<h2 className="text-3xl font-black tracking-tight md:text-4xl">Built to be trusted</h2>
						<div className="kt-rule my-5 h-1 w-20" />
						<div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
							{features.map((feature) => (
								<div key={feature.title} className="rounded-2xl border border-hairline bg-surface p-6">
									<h3 className="text-lg font-bold">{feature.title}</h3>
									<p className="mt-3 leading-relaxed text-muted">{feature.body}</p>
								</div>
							))}
						</div>
					</div>
				</section>

				{/* Closing call to action */}
				<section className="border-t border-hairline">
					<div className="mx-auto max-w-3xl px-6 py-20 text-center">
						<h2 className="text-3xl font-black tracking-tight md:text-4xl">
							A non-custodial home for your Keeta assets
						</h2>
						<p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-muted">
							Install the extension, create or import a wallet, and start exploring the Keeta ecosystem.
						</p>
						<div className="mt-9 flex flex-wrap justify-center gap-4">
							<InstallButton />
							<a
								href={links.gettingStarted}
								className="inline-flex items-center gap-1.5 rounded-full border border-hairline px-6 py-3 font-medium text-text transition-colors hover:border-[var(--kt-blue)]"
							>
								Getting started
								<ArrowUpRight size={16} aria-hidden="true" />
							</a>
						</div>
					</div>
				</section>
			</main>

			<footer className="border-t border-hairline">
				<div className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-12 sm:flex-row sm:items-start sm:justify-between">
					<div>
						<div className="flex items-center gap-3">
							<Image src="/keythings-logo.png" alt="" width={36} height={32} className="h-8 w-auto" />
							<Wordmark className="text-base" />
						</div>
						<p className="mt-4 max-w-sm text-sm leading-relaxed text-muted">
							Community-maintained and not an official product of the Keeta Network team. No third-party
							security audit has been completed.
						</p>
					</div>
					<nav className="grid grid-cols-2 gap-x-12 gap-y-3 text-sm sm:grid-cols-2">
						<a href={links.gettingStarted} className="text-muted transition-colors hover:text-text">
							Getting started
						</a>
						<a href={links.integration} className="text-muted transition-colors hover:text-text">
							Integration guide
						</a>
						<a href={links.apiReference} className="text-muted transition-colors hover:text-text">
							API reference
						</a>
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
