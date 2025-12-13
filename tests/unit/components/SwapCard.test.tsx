import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SwapCard } from '@keythings/extension-ui';

describe('SwapCard', () => {
	it('renders input mode with max balance button and calls handlers', async () => {
		const onTokenClick = vi.fn();
		const onMaxClick = vi.fn();
		const onAmountChange = vi.fn();
		const renderTokenIcon = vi.fn(() => <div data-testid="token-icon" />);

		render(
			<SwapCard
				label="From"
				token={{ ticker: 'KTA' }}
				balance="Balance: 123"
				isInput
				amount="1.23"
				onTokenClick={onTokenClick}
				onAmountChange={onAmountChange}
				onMaxClick={onMaxClick}
				renderTokenIcon={renderTokenIcon}
			/>
		);

		await userEvent.click(screen.getByRole('button', { name: 'Balance: 123' }));
		expect(onMaxClick).toHaveBeenCalledTimes(1);

		await userEvent.click(screen.getByRole('button', { name: 'KTA' }));
		expect(onTokenClick).toHaveBeenCalledTimes(1);
		expect(renderTokenIcon).toHaveBeenCalled();
		expect(screen.getByTestId('token-icon')).toBeInTheDocument();

		await userEvent.type(screen.getByRole('textbox'), '4');
		expect(onAmountChange).toHaveBeenCalled();
	});

	it('shows spinners when amount and tokens are loading', () => {
		render(
			<SwapCard
				label="To"
				token={null}
				balance="Balance: 0"
				isInput={false}
				amountLoading
				tokenLoading
				onTokenClick={() => undefined}
				renderTokenIcon={() => null}
			/>
		);

		expect(screen.getByRole('status', { name: 'Fetching swap rate' })).toBeInTheDocument();
		expect(screen.getByRole('status', { name: 'Loading tokens' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: /select/i })).toBeDisabled();
	});

	it('renders output mode amount fallback and secondary text', () => {
		render(
			<SwapCard
				label="To"
				token={null}
				balance="Balance: 0"
				isInput={false}
				amount=""
				amountLoading={false}
				tokenLoading={false}
				secondaryText="≈ $1.00"
				onTokenClick={() => undefined}
				renderTokenIcon={() => null}
			/>
		);

		expect(screen.getByText('0')).toBeInTheDocument();
		expect(screen.getByText('≈ $1.00')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Select' })).toBeEnabled();
	});
});
