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
		expect(screen.getByLabelText('Buy')).toBeInTheDocument();
		expect(screen.getByLabelText('Transactions')).toBeInTheDocument();
		expect(screen.getByLabelText('Profile')).toBeInTheDocument();
	});

	it('highlights active view', () => {
		render(<BottomNavbar activeView="profile" onNavigate={vi.fn()} />);
		const profileBtn = screen.getByLabelText('Profile');
		expect(profileBtn.className).toContain('active');
		const homeBtn = screen.getByLabelText('Home');
		expect(homeBtn.className).not.toContain('active');
	});

	it('calls onNavigate when clicking enabled item', () => {
		const onNavigate = vi.fn();
		render(<BottomNavbar activeView="overview" onNavigate={onNavigate} />);

		fireEvent.click(screen.getByLabelText('Profile'));
		expect(onNavigate).toHaveBeenCalledWith('profile');
	});

	it('does not highlight any item for unknown view', () => {
		render(<BottomNavbar activeView="overview" onNavigate={vi.fn()} />);
		expect(screen.getByLabelText('Home').className).not.toContain('active');
		expect(screen.getByLabelText('Inbox').className).not.toContain('active');
		expect(screen.getByLabelText('Buy').className).not.toContain('active');
		expect(screen.getByLabelText('Transactions').className).not.toContain('active');
		expect(screen.getByLabelText('Profile').className).not.toContain('active');
	});
});
