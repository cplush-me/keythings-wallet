import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import BottomNavbar, { BottomNavView } from '~/popup/components/BottomNavbar';

// Mock UI
vi.mock('@keythings/extension-ui', () => ({
	Button: ({ children, onClick, disabled, className, 'aria-label': ariaLabel }: any) => (
		<button
			onClick={onClick}
			disabled={disabled}
			className={className}
			aria-label={ariaLabel}
		>
			{children}
		</button>
	)
}));

describe('BottomNavbar', () => {
	it('renders all nav items', () => {
		render(<BottomNavbar activeView="overview" onNavigate={vi.fn()} />);
		expect(screen.getByLabelText('Home')).toBeInTheDocument();
		expect(screen.getByLabelText('Inbox')).toBeInTheDocument();
		expect(screen.getByLabelText('Contacts')).toBeInTheDocument();
		expect(screen.getByLabelText('Profile')).toBeInTheDocument();
		expect(screen.getByLabelText('Settings')).toBeInTheDocument();
	});

	it('highlights active view', () => {
		render(<BottomNavbar activeView="settings" onNavigate={vi.fn()} />);
		const settingsBtn = screen.getByLabelText('Settings');
		expect(settingsBtn.className).toContain('active');
		const homeBtn = screen.getByLabelText('Home');
		expect(homeBtn.className).not.toContain('active');
	});

	it('calls onNavigate when clicking enabled item', () => {
		const onNavigate = vi.fn();
		render(<BottomNavbar activeView="overview" onNavigate={onNavigate} />);

		fireEvent.click(screen.getByLabelText('Settings'));
		expect(onNavigate).toHaveBeenCalledWith('settings');
	});

	it('does not call onNavigate when clicking disabled item', () => {
		const onNavigate = vi.fn();
		render(<BottomNavbar activeView="overview" onNavigate={onNavigate} />);

		// Inbox is disabled in code
		fireEvent.click(screen.getByLabelText('Inbox'));
		expect(onNavigate).not.toHaveBeenCalled();
	});

	it('maps developer view to profile active state', () => {
		render(<BottomNavbar activeView="developer" onNavigate={vi.fn()} />);
		const profileBtn = screen.getByLabelText('Profile');
		expect(profileBtn.className).toContain('active'); // Needs logic update in component if Profile is disabled but highlighted? 
		// Component logic: const isActive = activeView === item.id || (item.id === 'profile' && activeView === 'developer');
		// It sets class 'active'.
	});
});
