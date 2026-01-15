import type { TokenRow } from '~/types/token';
import type { ContactRecord } from '~/features/contacts/model';

export type SendStep = 'payout' | 'form' | 'review' | 'password' | 'processing' | 'result';

export type BankAccountTypeDetail = 'checking' | 'savings';

export type BankDestinationState = {
	beneficiaryName: string;
	bankName: string;
	accountNumber: string;
	routingNumber: string;
	accountTypeDetail: BankAccountTypeDetail;
	iban: string;
	bic: string;
};

export type PayoutMethodId = string;

export type SendFormInputs = {
	to: string;
	toName?: string;
	amount: string;
	tokenAddress: string | null;
	payoutMethodId: PayoutMethodId;
	bankDestination: BankDestinationState;
};

export type SendFormErrors = {
	to?: string;
	amount?: string;
	tokenAddress?: string;
	bankDestination?: {
		beneficiaryName?: string;
		bankName?: string;
		accountNumber?: string;
		routingNumber?: string;
		iban?: string;
		bic?: string;
	};
};

export type ReviewData = {
	to: string;
	toName?: string;
	amount: bigint;
	displayAmount: string;
	token: TokenRow;
	payoutMethodId?: PayoutMethodId;
};

export type TransferStatus = {
	transferId?: string;
	status?: string;
	evmTxHash?: string;
	updatedAt?: number;
};

export type KycStatus = 'unknown' | 'checking' | 'verified' | 'unverified';

export type BankQuote = {
	rate: string | null;
	estimatedReceive: string | null;
	fee: string | null;
	expiresAt: number | null;
};

export type SendFormState = {
	form: SendFormInputs;
	errors: SendFormErrors;
	isContactMenuOpen: boolean;
	isTokenMenuOpen: boolean;
	isAccountTypeOpen: boolean;
	showPassword: boolean;
	isLoadingContacts: boolean;
	isSending: boolean;
	bankQuoteLoading: boolean;
	contacts: ContactRecord[];
	baseTokenRow: TokenRow | null;
	reviewData: ReviewData | null;
	transferStatus: TransferStatus | null;
	supportedAnchorTokens: Set<string>;
	kycStatus: KycStatus;
	bankQuote: BankQuote | null;
	bankQuoteError: string | null;
	bankFlagIcons: { usd?: string; eur?: string };
	resultMessage: string | null;
	processingVideoError: boolean;
	requirePasswordPerTransaction: boolean;
	walletName: string;
};
