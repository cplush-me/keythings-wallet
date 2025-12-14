import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PopupShellAction } from '~/popup/components/PopupShellAction';

describe('PopupShellAction', () => {
    describe('Basic Rendering', () => {
        it('renders children content', () => {
            render(
                <PopupShellAction>
                    <div>Test Content</div>
                </PopupShellAction>
            );

            expect(screen.getByText('Test Content')).toBeInTheDocument();
        });

        it('renders with title when provided', () => {
            render(
                <PopupShellAction title="Test Title">
                    <div>Content</div>
                </PopupShellAction>
            );

            expect(screen.getByText('Test Title')).toBeInTheDocument();
        });

        it('renders back button when onBack is provided', () => {
            const mockOnBack = vi.fn();

            render(
                <PopupShellAction onBack={mockOnBack}>
                    <div>Content</div>
                </PopupShellAction>
            );

            const backButton = screen.getByRole('button', { name: /back/i });
            expect(backButton).toBeInTheDocument();
        });

        it('calls onBack when back button is clicked', async () => {
            const user = userEvent.setup();
            const mockOnBack = vi.fn();

            render(
                <PopupShellAction onBack={mockOnBack}>
                    <div>Content</div>
                </PopupShellAction>
            );

            const backButton = screen.getByRole('button', { name: /back/i });
            await user.click(backButton);

            expect(mockOnBack).toHaveBeenCalledTimes(1);
        });

        it('renders footer when provided', () => {
            const footer = <button>Footer Button</button>;

            render(
                <PopupShellAction footer={footer}>
                    <div>Content</div>
                </PopupShellAction>
            );

            expect(screen.getByRole('button', { name: /footer button/i })).toBeInTheDocument();
        });

        it('renders title icon when provided', () => {
            const icon = <svg data-testid="custom-icon" />;

            render(
                <PopupShellAction title="Test" titleIcon={icon}>
                    <div>Content</div>
                </PopupShellAction>
            );

            expect(screen.getByTestId('custom-icon')).toBeInTheDocument();
        });
    });

    describe('noPadding Prop (New Feature)', () => {
        it('applies default padding class when noPadding is false', () => {
            const { container } = render(
                <PopupShellAction noPadding={false}>
                    <div data-testid="content">Content</div>
                </PopupShellAction>
            );

            const contentContainer = container.querySelector('.popup-shell-action-content');
            expect(contentContainer).toBeInTheDocument();
            expect(contentContainer).not.toHaveClass('popup-shell-action-content--no-padding');
        });

        it('applies no-padding class when noPadding is true', () => {
            const { container } = render(
                <PopupShellAction noPadding={true}>
                    <div data-testid="content">Content</div>
                </PopupShellAction>
            );

            const contentContainer = container.querySelector('.popup-shell-action-content');
            expect(contentContainer).toBeInTheDocument();
            expect(contentContainer).toHaveClass('popup-shell-action-content--no-padding');
        });

        it('applies default padding when noPadding is not provided', () => {
            const { container } = render(
                <PopupShellAction>
                    <div data-testid="content">Content</div>
                </PopupShellAction>
            );

            const contentContainer = container.querySelector('.popup-shell-action-content');
            expect(contentContainer).toBeInTheDocument();
            expect(contentContainer).not.toHaveClass('popup-shell-action-content--no-padding');
        });

        it('combines no-padding class with content class correctly', () => {
            const { container } = render(
                <PopupShellAction noPadding={true}>
                    <div>Content</div>
                </PopupShellAction>
            );

            const contentContainer = container.querySelector('.popup-shell-action-content');
            expect(contentContainer?.className).toContain('popup-shell-action-content');
            expect(contentContainer?.className).toContain('popup-shell-action-content--no-padding');
        });
    });

    describe('Progress Bar', () => {
        it('renders progress bar when progress prop is provided', () => {
            const { container } = render(
                <PopupShellAction title="Test" progress={50}>
                    <div>Content</div>
                </PopupShellAction>
            );

            const progressBar = container.querySelector('.popup-shell-action-progress');
            expect(progressBar).toBeInTheDocument();
            expect(progressBar).toHaveAttribute('role', 'progressbar');
            expect(progressBar).toHaveAttribute('aria-valuenow', '50');
        });

        it('does not render progress bar when progress is not provided', () => {
            const { container } = render(
                <PopupShellAction title="Test">
                    <div>Content</div>
                </PopupShellAction>
            );

            const progressBar = container.querySelector('.popup-shell-action-progress');
            expect(progressBar).not.toBeInTheDocument();
        });

        it('clamps progress value to 0-100 range', () => {
            const { container: container1 } = render(
                <PopupShellAction title="Test" progress={150}>
                    <div>Content</div>
                </PopupShellAction>
            );

            let progressBar = container1.querySelector('.popup-shell-action-progress');
            expect(progressBar).toHaveAttribute('aria-valuenow', '100');

            const { container: container2 } = render(
                <PopupShellAction title="Test" progress={-10}>
                    <div>Content</div>
                </PopupShellAction>
            );

            progressBar = container2.querySelector('.popup-shell-action-progress');
            expect(progressBar).toHaveAttribute('aria-valuenow', '0');
        });

        it('sets progress indicator width based on value', () => {
            const { container } = render(
                <PopupShellAction title="Test" progress={75}>
                    <div>Content</div>
                </PopupShellAction>
            );

            const indicator = container.querySelector('.popup-shell-action-progress-indicator');
            expect(indicator).toHaveStyle({ width: '75%' });
        });
    });

    describe('Side Panel Detection', () => {
        it('applies sidepanel class when view param is sidepanel', () => {
            // Mock window.location.search
            const originalSearch = window.location.search;
            Object.defineProperty(window, 'location', {
                writable: true,
                value: { search: '?view=sidepanel' }
            });

            const { container } = render(
                <PopupShellAction>
                    <div>Content</div>
                </PopupShellAction>
            );

            const shell = container.querySelector('.popup-shell-action');
            expect(shell).toHaveClass('popup-shell-action--sidepanel');

            // Restore
            Object.defineProperty(window, 'location', {
                writable: true,
                value: { search: originalSearch }
            });
        });

        it('does not apply sidepanel class in popup mode', () => {
            // Ensure no sidepanel param
            const originalSearch = window.location.search;
            Object.defineProperty(window, 'location', {
                writable: true,
                value: { search: '' }
            });

            const { container } = render(
                <PopupShellAction>
                    <div>Content</div>
                </PopupShellAction>
            );

            const shell = container.querySelector('.popup-shell-action');
            expect(shell).not.toHaveClass('popup-shell-action--sidepanel');

            // Restore
            Object.defineProperty(window, 'location', {
                writable: true,
                value: { search: originalSearch }
            });
        });
    });

    describe('Integration with noPadding and other props', () => {
        it('renders correctly with all props combined', () => {
            const mockOnBack = vi.fn();
            const footer = <button>Action</button>;
            const icon = <svg data-testid="icon" />;

            const { container } = render(
                <PopupShellAction
                    title="Full Featured"
                    titleIcon={icon}
                    onBack={mockOnBack}
                    progress={60}
                    footer={footer}
                    noPadding={true}
                    className="custom-class"
                >
                    <div data-testid="content">Content</div>
                </PopupShellAction>
            );

            // Check all features are present
            expect(screen.getByText('Full Featured')).toBeInTheDocument();
            expect(screen.getByTestId('icon')).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /back/i })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /action/i })).toBeInTheDocument();
            expect(container.querySelector('.popup-shell-action-progress')).toBeInTheDocument();

            // Check noPadding is applied
            const contentContainer = container.querySelector('.popup-shell-action-content');
            expect(contentContainer).toHaveClass('popup-shell-action-content--no-padding');

            // Check custom className
            const shell = container.querySelector('.popup-shell-action');
            expect(shell).toHaveClass('custom-class');
        });

        it('renders minimal setup with just children', () => {
            render(
                <PopupShellAction>
                    <div data-testid="minimal">Minimal Content</div>
                </PopupShellAction>
            );

            expect(screen.getByTestId('minimal')).toBeInTheDocument();
        });

        it('renders minimal setup with noPadding enabled', () => {
            const { container } = render(
                <PopupShellAction noPadding>
                    <div data-testid="no-padding-minimal">Content</div>
                </PopupShellAction>
            );

            expect(screen.getByTestId('no-padding-minimal')).toBeInTheDocument();
            const contentContainer = container.querySelector('.popup-shell-action-content');
            expect(contentContainer).toHaveClass('popup-shell-action-content--no-padding');
        });
    });

    describe('Accessibility', () => {
        it('maintains proper ARIA attributes for progressbar', () => {
            const { container } = render(
                <PopupShellAction title="Test" progress={45}>
                    <div>Content</div>
                </PopupShellAction>
            );

            const progressBar = container.querySelector('.popup-shell-action-progress');
            expect(progressBar).toHaveAttribute('role', 'progressbar');
            expect(progressBar).toHaveAttribute('aria-valuemin', '0');
            expect(progressBar).toHaveAttribute('aria-valuemax', '100');
            expect(progressBar).toHaveAttribute('aria-valuenow', '45');
        });

        it('back button is keyboard accessible', async () => {
            const user = userEvent.setup();
            const mockOnBack = vi.fn();

            render(
                <PopupShellAction onBack={mockOnBack}>
                    <div>Content</div>
                </PopupShellAction>
            );

            const backButton = screen.getByRole('button', { name: /back/i });
            backButton.focus();
            expect(backButton).toHaveFocus();

            await user.keyboard('{Enter}');
            expect(mockOnBack).toHaveBeenCalled();
        });
    });
});
