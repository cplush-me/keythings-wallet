import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
	Badge,
	Banner,
	Button,
	Checkbox,
	IconButton,
	Input,
	InputMessage,
	Modal,
	TabPanel,
	Tabs,
	TabsList,
	TabTrigger,
	Toggle
} from '@keythings/extension-ui';

describe('UI primitives', () => {
	it('applies loading state to Button with spinner and aria-busy', () => {
		render(
			<Button loading loadingLabel="Saving">
				Save
			</Button>
		);

		const button = screen.getByRole('button', { name: 'Saving' });
		expect(button).toBeDisabled();
		expect(button).toHaveAttribute('aria-busy', 'true');
		expect(button.querySelector('.keeta-spinner')).not.toBeNull();
	});

	it('combines describedby ids for Input when invalid', () => {
		render(
			<>
				<Input
					aria-describedby="custom"
					descriptionId="desc"
					errorId="err"
					invalid
					placeholder="email"
				/>
				<InputMessage id="desc">Helper</InputMessage>
				<InputMessage id="err" tone="danger">
					Error
				</InputMessage>
			</>
		);

		const input = screen.getByRole('textbox');
		expect(input).toHaveAttribute('aria-invalid', 'true');
		expect(input.getAttribute('aria-describedby')).toContain('custom');
		expect(input.getAttribute('aria-describedby')).toContain('desc');
		expect(input.getAttribute('aria-describedby')).toContain('err');
	});

	it('toggles switch role and calls handler', async () => {
		const onChange = vi.fn();
		render(<Toggle aria-label="Enable notifications" checked={false} onCheckedChange={onChange} />);

		const toggle = screen.getByRole('switch', { name: 'Enable notifications' });
		await userEvent.click(toggle);
		expect(onChange).toHaveBeenCalledWith(true);
	});

	it('sets proper aria wiring for Tabs', () => {
		render(
			<Tabs defaultValue="assets-tab">
				<TabsList>
					<TabTrigger value="assets-tab" tabId="assets-tab" panelId="assets-panel">
						Assets
					</TabTrigger>
					<TabTrigger value="activity-tab" tabId="activity-tab" panelId="activity-panel">
						Activity
					</TabTrigger>
				</TabsList>
				<TabPanel value="assets-tab" tabId="assets-tab" panelId="assets-panel" forceMount>
					Assets panel
				</TabPanel>
				<TabPanel value="activity-tab" tabId="activity-tab" panelId="activity-panel" forceMount>
					Activity panel
				</TabPanel>
			</Tabs>
		);

		const assetsTab = screen.getByRole('tab', { name: 'Assets' });
		const activityTab = screen.getByRole('tab', { name: 'Activity' });
		expect(assetsTab).toHaveAttribute('aria-selected', 'true');
		expect(activityTab).toHaveAttribute('aria-selected', 'false');


		// Check if element exists by ID (using direct DOM check as getAllByRole can be flaky with hidden elements)
		const hiddenPanel = document.getElementById('activity-panel');
		expect(hiddenPanel).not.toBeNull();
		expect(hiddenPanel!).toHaveAttribute('hidden');
	});

	it('wires Checkbox description and error to aria-describedby', () => {
		render(
			<Checkbox
				checked
				onCheckedChange={() => undefined}
				label="Terms"
				description="You must accept terms"
				error="Required"
			/>
		);

		const checkbox = screen.getByRole('checkbox', { name: /Terms/i });
		expect(checkbox.getAttribute('aria-describedby')).toContain('description');
		expect(checkbox.getAttribute('aria-describedby')).toContain('error');
		expect(checkbox).toHaveAttribute('aria-invalid', 'true');
	});

	it('closes Modal on overlay click', async () => {
		const onClose = vi.fn();
		render(
			<Modal open title="Title" onClose={onClose}>
				Body
			</Modal>
		);

		await userEvent.click(screen.getByTestId('dialog-overlay'));
		expect(onClose).toHaveBeenCalled();
	});

	it('renders Badge and Banner with semantic roles', () => {
		render(
			<>
				<Badge>Neutral</Badge>
				<Banner variant="danger" title="Error" description="Something went wrong" />
			</>
		);

		expect(screen.getByText('Neutral')).toBeInTheDocument();
		expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
	});

	it('renders IconButton with button role', () => {
		render(
			<IconButton aria-label="Refresh" variant="ghost">
				↻
			</IconButton>
		);

		expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
	});
});
