import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import NetworkStatusBanner from '~/popup/components/NetworkStatusBanner';
import { NetworkStatusChecker, NetworkErrorHandler } from '~/lib/network-error-handler';

// Mock UI components
vi.mock('@keythings/extension-ui', () => ({
	Banner: ({ children, variant, className }: any) => <div data-testid="banner" data-variant={variant} className={className}>{children}</div>,
	Button: ({ children, onClick, title }: any) => <button onClick={onClick} title={title}>{children}</button>
}));

// Mock Utils
vi.mock('~/lib/network-error-handler', () => ({
	NetworkStatusChecker: {
		init: vi.fn(),
		isNetworkOnline: vi.fn(),
		addListener: vi.fn()
	},
	NetworkErrorHandler: {
		analyzeError: vi.fn(),
		isAPIEndpointError: vi.fn()
	}
}));

describe('NetworkStatusBanner', () => {
	let statusListener: (online: boolean) => void;

	beforeEach(() => {
		vi.clearAllMocks();

		// Default online
		(NetworkStatusChecker.isNetworkOnline as any).mockReturnValue(true);
		(NetworkStatusChecker.addListener as any).mockImplementation((cb: any) => {
			statusListener = cb;
			return vi.fn(); // remove listener
		});
	});

	it('renders nothing when online and no error', () => {
		render(<NetworkStatusBanner />);
		expect(screen.queryByTestId('banner')).not.toBeInTheDocument();
	});

	it('shows banner when offline detected initially', () => {
		(NetworkStatusChecker.isNetworkOnline as any).mockReturnValue(false);
		render(<NetworkStatusBanner />);
		expect(screen.getByTestId('banner')).toBeInTheDocument();
		expect(screen.getByText('No Internet Connection')).toBeInTheDocument();
	});

	it('shows banner when status changes to offline', () => {
		render(<NetworkStatusBanner />);
		expect(screen.queryByTestId('banner')).not.toBeInTheDocument();

		act(() => {
			statusListener(false);
		});

		expect(screen.getByTestId('banner')).toBeInTheDocument();
		expect(screen.getByText('No Internet Connection')).toBeInTheDocument();
	});

	it('hides banner when manually dismissed', () => {
		(NetworkStatusChecker.isNetworkOnline as any).mockReturnValue(false);
		render(<NetworkStatusBanner />);

		const dismissBtn = screen.getByTitle('Dismiss');
		fireEvent.click(dismissBtn);

		expect(screen.queryByTestId('banner')).not.toBeInTheDocument();
	});

	it('retries connection', () => {
		(NetworkStatusChecker.isNetworkOnline as any).mockReturnValue(false); // Initially offline
		render(<NetworkStatusBanner />);

		// Simulate retry checks network and finds it online
		(NetworkStatusChecker.isNetworkOnline as any).mockReturnValue(true);
		const retryBtn = screen.getByTitle('Retry connection');
		fireEvent.click(retryBtn);

		expect(screen.queryByTestId('banner')).not.toBeInTheDocument();
	});

	it('shows banner on unhandled promise rejection (Network Error)', () => {
		render(<NetworkStatusBanner />);

		// Mock analyzeError to say yes
		(NetworkErrorHandler.analyzeError as any).mockReturnValue({ isNetworkError: true });

		act(() => {
			const event = new PromiseRejectionEvent('unhandledrejection', {
				promise: Promise.resolve() as any, // FIXED: Use resolved promise
				reason: new Error('Network Fail')
			});
			window.dispatchEvent(event);
		});

		expect(screen.getByTestId('banner')).toBeInTheDocument();
	});

	it('ignores non-network unhandled rejections', () => {
		render(<NetworkStatusBanner />);

		(NetworkErrorHandler.analyzeError as any).mockReturnValue({ isNetworkError: false });

		act(() => {
			const event = new PromiseRejectionEvent('unhandledrejection', {
				promise: Promise.resolve() as any, // FIXED: Use resolved promise
				reason: new Error('Logic Fail')
			});
			window.dispatchEvent(event);
		});

		expect(screen.queryByTestId('banner')).not.toBeInTheDocument();
	});
});
