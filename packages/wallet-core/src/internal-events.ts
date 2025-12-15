type WalletCoreInternalEvent = {
	code: 'security' | 'policy';
	message: string;
	timestamp?: number;
	data?: { [key: string]: unknown };
};

type WalletCoreInternalEventHandler = (event: WalletCoreInternalEvent) => void | Promise<void>;

let handler: WalletCoreInternalEventHandler | undefined;

export function setWalletCoreInternalEventHandler(next: WalletCoreInternalEventHandler | undefined): void {
	handler = next;
}

export function emitWalletCoreInternalEvent(event: WalletCoreInternalEvent): void {
	const current = handler;
	if (!current) {
		return;
	}
	try {
		void current(event);
	} catch {
		return;
	}
}
