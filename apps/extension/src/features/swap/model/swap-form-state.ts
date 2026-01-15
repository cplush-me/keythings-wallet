import type { TokenRow } from '~/types/token';
import type { ResolverRecord } from '~/lib/resolvers';

export type SwapStep = 'form' | 'review' | 'password' | 'processing' | 'result';

export type SwapReviewData = {
	fromToken: TokenRow;
	toToken: TokenRow;
	sendAmount: bigint;
	sendDisplay: string;
	receiveDisplay: string | null;
};

export type SwapFormState = {
	fromToken: string;
	toToken: string;
	amount: string;
	resolverAddress: string;
	isResolverMenuOpen: boolean;
	isTokenMenuOpen: boolean;
	activeTokenSelector: 'from' | 'to' | null;
	isReceivePreviewLoading: boolean;
	isTokensLoading: boolean;
	isMetadataLoading: boolean;
	isSending: boolean;
	resolvers: ResolverRecord[];
	tradeableToTokens: string[];
	allTradeableToTokens: string[];
	validSourceAddresses: Set<string>;
	externalFxTokens: TokenRow[];
	receiveAmountPreview: string;
	previewRateText: string | null;
	previewCostText: string | null;
	reviewData: SwapReviewData | null;
	estimatedReceive: string | null;
	error: string | null;
	resultMessage: string | null;
	processingVideoError: boolean;
	requirePasswordPerTransaction: boolean;
};

const initialState: SwapFormState = {
	fromToken: '',
	toToken: '',
	amount: '',
	resolverAddress: '',
	isResolverMenuOpen: false,
	isTokenMenuOpen: false,
	activeTokenSelector: null,
	isReceivePreviewLoading: false,
	isTokensLoading: false,
	isMetadataLoading: false,
	isSending: false,
	resolvers: [],
	tradeableToTokens: [],
	allTradeableToTokens: [],
	validSourceAddresses: new Set(),
	externalFxTokens: [],
	receiveAmountPreview: '0',
	previewRateText: null,
	previewCostText: null,
	reviewData: null,
	estimatedReceive: null,
	error: null,
	resultMessage: null,
	processingVideoError: false,
	requirePasswordPerTransaction: false
};

export { initialState };
