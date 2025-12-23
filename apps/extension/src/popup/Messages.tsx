import React from 'react';
import { Button } from '@keythings/extension-ui';

interface MessagesProps {
	onSelectConversation: (address: string) => void;
	onNavigateToContacts: () => void;
	onNavigateToAddContact: () => void;
}

/**
 * Placeholder shell for future messaging experience.
 * All previous inbox/chat logic has been removed intentionally.
 */
export const Messages: React.FC<MessagesProps> = ({
	onNavigateToContacts,
	onNavigateToAddContact
}) => {
	return (
		<div className="messenger-shell">
			<div className="messenger-header">
				<h2>Messages</h2>
			</div>
			<div className="messenger-empty-state empty-state">
				<div className="empty-state-icon messenger-empty-icon" aria-hidden="true">
					<span role="img" aria-label="chat">💬</span>
				</div>
				<div className="messenger-empty-copy">
					<h3 className="empty-state-title">Messaging is being rebuilt</h3>
					<p className="empty-state-description">
						The inbox and chat experience will return with a new implementation. For now, this page is a
						placeholder.
					</p>
				</div>
				<div className="empty-state-actions">
					<Button variant="primary" onClick={onNavigateToAddContact}>
						Add contact
					</Button>
					<Button variant="ghost" onClick={onNavigateToContacts}>
						Manage contacts
					</Button>
				</div>
			</div>
		</div>
	);
};
