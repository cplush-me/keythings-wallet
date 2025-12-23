import React from 'react';

interface ConversationProps {
	address: string;
}

/**
 * Placeholder shell for the new messaging implementation.
 * This view intentionally renders nothing from the legacy chat flow.
 */
export const Conversation: React.FC<ConversationProps> = ({ address }) => {
	return (
		<div className="messenger-thread">
			<div className="messenger-empty-state empty-state">
				<div className="empty-state-icon messenger-empty-icon" aria-hidden="true">
					<span role="img" aria-label="chat">💬</span>
				</div>
				<div className="messenger-empty-copy">
					<h3 className="empty-state-title">Conversation placeholder</h3>
					<p className="empty-state-description">
						The chat view for {address} will be rebuilt with the new messaging experience.
					</p>
				</div>
			</div>
		</div>
	);
};
