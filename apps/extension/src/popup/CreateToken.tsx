import React from "react";
import { CheckCircle2, Eye, EyeOff, Loader2, LockKeyhole, Sparkles, Upload, Trash2, Wallet } from "lucide-react";
import { Schema, Either, ParseResult } from 'effect';
import { useUserClient } from "~/lib/use-user-client";
import { useKeeta } from "~/lib/keeta-provider";
import { useMountedRef } from "~/lib/use-mounted-ref";
import { createTokenWithMetadata } from "~/lib/token-creation";
import { useTokenOperationFeeQuote } from "~/lib/use-token-operation-fee-quote";
import { getActiveWalletName } from "~/lib/wallet-info";
import { getWalletSettings } from "~/lib/settings";
import { createOptimisticHistoryEntry, OPERATION_TYPES } from "~/lib/optimistic-history";
import { useSlidingPanels, SLIDING_PANEL_TRANSITION_DURATION } from "./hooks/useSlidingPanels";
import { Button, Input } from "@keythings/extension-ui";
import ActionButton from "./components/ActionButton";
import AutoFitText from "./components/AutoFitText";
import { secureLogger } from "~/lib/secure-logger";
import { convertImageSmart, getIconUrlFromResult } from "~/lib/image-to-svg";
import { PopupPageHeader } from "./components/PopupPageHeader";
import {
	buildMetadataWithIcon,
	calculateIconBudget,
	calculateMetadataSize,
	METADATA_CHAR_LIMIT
} from "~/lib/metadata-budget";
import type { TokenMetadataV2 } from "~/types/token";
import { formatTokenAmountWithCommas } from "~/lib/keeta-amount-utils";
import { useBaseTokenInfo } from "~/lib/token-service";
import { shallow } from "zustand/vanilla/shallow";
import { showToast } from "~/lib/ui-store";

type TokenCreationMetadataDraft = TokenMetadataV2;

type TokenIconPayload =
	| { format: "svg"; data: string }
	| { format: "raster"; data: string; mimeType?: string };

const shortAddress = (value: string): string =>
	value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

import { PROCESSING_ANIMATION_URL as PROCESSING_AVATAR_URL } from './lib/assets';

type CreateTokenStep = "form" | "review" | "password" | "processing" | "success";

const CREATE_TOKEN_FLOW: readonly CreateTokenStep[] = [
	"form",
	"review",
	"password",
	"processing",
	"success"
];

type CreateTokenReviewData = {
	name: string;
	ticker: string;
	access: "private" | "public";
	decimals: number;
	supply: string;
	supplyBaseUnits: bigint;
	iconPreview?: string | null;
};

type CreateTokenPayload = {
	name: string;
	ticker: string;
	access: "private" | "public";
	decimals: number;
	initialSupply: bigint;
	iconDataForCreate?: { type: "svg"; svgData: string } | { type: "image"; imageData: string };
};

type CreateTokenProps = {
	onBack?: () => void;
	onFooterChange?: (footer: React.ReactNode) => void;
	onProgressChange?: (progress: number | null) => void;
	onSuccess?: (tokenAddress: string) => void;
};

const TokenNameSchema = Schema.String.pipe(
	Schema.trimmed(),
	Schema.minLength(1, { message: () => 'Token name is required.' })
);

const TokenTickerSchema = Schema.String.pipe(
	Schema.trimmed(),
	Schema.minLength(1, { message: () => 'Token ticker is required.' }),
	Schema.maxLength(4, { message: () => 'Token ticker must be between 1 and 4 characters.' }),
	Schema.filter((value: string) => /^[A-Z]+$/.test(value), { message: () => 'Token ticker must be letters only (A-Z).' })
);

const TokenSupplySchema = Schema.String.pipe(
	Schema.trimmed(),
	Schema.filter((value: string) => /^[0-9]+$/.test(value), { message: () => 'Token supply must be a positive integer.' }),
	Schema.filter((value: string) => {
		try {
			return BigInt(value) > 0n;
		} catch {
			return false;
		}
	}, { message: () => 'Token supply must be a positive integer.' })
);

const TokenDecimalsSchema = Schema.String.pipe(
	Schema.trimmed(),
	Schema.filter((value) => /^(?:[0-9]|1[0-8])$/.test(value), { message: () => 'Token decimal places must be between 0 and 18.' })
);

const TokenAccessSchema = Schema.Union(Schema.Literal('private'), Schema.Literal('public'));

interface TokenCreationFormInput {
	name: string;
	ticker: string;
	supply: string;
	decimals: string;
	access: 'private' | 'public';
}

const TokenCreationFormSchema = Schema.Struct({
	name: TokenNameSchema,
	ticker: TokenTickerSchema,
	supply: TokenSupplySchema,
	decimals: TokenDecimalsSchema,
	access: TokenAccessSchema
});

/**
 * CreateToken content component - displays token creation form.
 */
const CreateToken: React.FC<CreateTokenProps> = ({ onBack, onFooterChange, onProgressChange, onSuccess }) => {
	const { client, accountAddress } = useUserClient();
	const { unlockSession } = useKeeta(
		state => ({ unlockSession: state.unlockSession }),
		shallow
	);
	const mountedRef = useMountedRef();

	// Form state
	const [tokenName, setTokenName] = React.useState("");
	const [tokenTicker, setTokenTicker] = React.useState("");
	const [tokenSupply, setTokenSupply] = React.useState("");
	const [tokenDecimals, setTokenDecimals] = React.useState("9");
	const [tokenAccess, setTokenAccess] = React.useState<"private" | "public">(
		"public"
	);
	const [uploadedImage, setUploadedImage] = React.useState<string | null>(null);
	const [uploadedIconPayload, setUploadedIconPayload] =
		React.useState<TokenIconPayload | null>(null);
	const [tokenImageError, setTokenImageError] = React.useState<string | null>(
		null
	);
	const [tokenLoading, setTokenLoading] = React.useState(false);
	const [walletName, setWalletName] = React.useState("Account 1");
	const [requirePasswordPerTransaction, setRequirePasswordPerTransaction] = React.useState(false);
	const [password, setPassword] = React.useState("");
	const [showPassword, setShowPassword] = React.useState(false);
	const [processingVideoError, setProcessingVideoError] = React.useState(false);
	const [resultTokenAddress, setResultTokenAddress] = React.useState<string | null>(null);
	const [resultMessage, setResultMessage] = React.useState<string | null>(null);
	const [reviewData, setReviewData] = React.useState<CreateTokenReviewData | null>(null);
	const [pendingPayload, setPendingPayload] = React.useState<CreateTokenPayload | null>(null);

	const {
		active: step,
		previous: previousStep,
		direction: stepDirection,
		animating: isStepAnimating,
		goTo: goToStep,
		isInstant
	} = useSlidingPanels<CreateTokenStep>({
		initial: "form",
		order: CREATE_TOKEN_FLOW,
		duration: SLIDING_PANEL_TRANSITION_DURATION
	});

	const successHandledRef = React.useRef(false);

	// Form refs
	const formRef = React.useRef<HTMLFormElement>(null);
	const fileInputRef = React.useRef<HTMLInputElement>(null);
	const formId = "createTokenForm";

	// Form errors
	const [errors, setErrors] = React.useState<{
		name?: string;
		ticker?: string;
		supply?: string;
		decimals?: string;
		password?: string;
		form?: string;
	}>({});

	const canReview = React.useMemo(
		() => Boolean(tokenName.trim() && tokenTicker.trim() && tokenSupply.trim()),
		[tokenName, tokenTicker, tokenSupply]
	);

	// Clear field error
	const clearFieldError = React.useCallback((field: keyof typeof errors) => {
		setErrors((prev) => {
			const newErrors = { ...prev };
			delete newErrors[field];
			return newErrors;
		});
	}, []);

	const buildTokenMetadataBase =
		React.useCallback((): TokenCreationMetadataDraft => {
			const decimalsNumber = Number.parseInt(tokenDecimals, 10);
			const safeDecimals =
				Number.isNaN(decimalsNumber) || decimalsNumber < 0
					? 0
					: Math.min(decimalsNumber, 18);

			const metadata: TokenCreationMetadataDraft = {
				v: "2",
				ticker: tokenTicker || "TOKEN",
				decimalPlaces: safeDecimals,
				accessMode: tokenAccess
			};

			const trimmedName = tokenName.trim();
			if (trimmedName) {
				metadata.name = trimmedName;
			}

			return metadata;
		}, [tokenAccess, tokenDecimals, tokenName, tokenTicker]);

	const doesIconFitMetadata = React.useCallback(
		(metadataBase: TokenCreationMetadataDraft, icon?: TokenIconPayload) => {
			const candidate = icon
				? buildMetadataWithIcon(
					metadataBase,
					icon.format === "svg"
						? { format: "svg", data: icon.data }
						: { format: "raster", data: icon.data, iconType: icon.mimeType }
				)
				: buildMetadataWithIcon(metadataBase, undefined);

			return {
				fits: candidate.fits,
				size: candidate.size,
				metadata: candidate.metadata
			};
		},
		[]
	);

	// Check if form content overflows and show scroll hint
	React.useEffect(() => {
		const checkOverflow = () => {
			if (!formRef.current) {
				return;
			}
			formRef.current.style.setProperty(
				"--form-overflow",
				formRef.current.scrollHeight > formRef.current.clientHeight ? "1" : "0"
			);
		};

		checkOverflow();
		window.addEventListener("resize", checkOverflow);
		return () => window.removeEventListener("resize", checkOverflow);
	}, []);

	React.useEffect(() => {
		let mounted = true;
		const loadSettingsAndName = async () => {
			try {
				const [settings, name] = await Promise.all([
					getWalletSettings(),
					getActiveWalletName()
				]);
				if (mounted) {
					setRequirePasswordPerTransaction(settings.requirePasswordPerTransaction);
					setWalletName(name);
				}
			} catch (error) {
				secureLogger.warn("CreateToken: failed to load wallet settings or name", error);
			}
		};

		void loadSettingsAndName();

		return () => {
			mounted = false;
		};
	}, []);

	const tokenSupplyBaseUnits = React.useMemo(() => {
		const trimmedSupply = tokenSupply.trim();
		if (!trimmedSupply || !/^[0-9]+$/.test(trimmedSupply)) {
			return undefined;
		}

		const decimalsNumber = Number.parseInt(tokenDecimals, 10);
		if (
			!Number.isFinite(decimalsNumber) ||
			decimalsNumber < 0 ||
			decimalsNumber > 18
		) {
			return undefined;
		}

		try {
			const supplyAsBigInt = BigInt(trimmedSupply);
			if (supplyAsBigInt <= 0n) {
				return undefined;
			}

			const decimalMultiplier = BigInt(10) ** BigInt(decimalsNumber);
			return supplyAsBigInt * decimalMultiplier;
		} catch {
			return undefined;
		}
	}, [tokenSupply, tokenDecimals]);

	// Operation fee calculation
	const {
		fee,
		feeKta,
		loading: feeLoading,
		error: feeError,
		isEnabled: isFeeEnabled
	} = useTokenOperationFeeQuote({
		client: client || undefined,
		operation: "createToken",
		amount: tokenSupplyBaseUnits,
		accessMode: tokenAccess,
		enabled: Boolean(client),
		requireTokenAddress: false
	});

	const baseTokenInfo = useBaseTokenInfo();

	const displayFee = React.useMemo(() => {
		if (feeLoading || feeError) return null;
		try {
			if (!baseTokenInfo || !fee) return feeKta;
			const raw = BigInt(fee);
			const formatted = formatTokenAmountWithCommas(raw, baseTokenInfo.decimalPlaces);
			return `${formatted} ${baseTokenInfo.ticker}`.trim();
		} catch {
			return feeKta;
		}
	}, [fee, feeLoading, feeError, feeKta, baseTokenInfo]);

	// Handle image upload
	const handleImageUpload = async (
		event: React.ChangeEvent<HTMLInputElement>
	) => {
		const file = event.target.files?.[0];
		if (!file) return;

		// Validate file type
		if (!file.type.startsWith("image/")) {
			setTokenImageError("Please select a valid image file.");
			return;
		}

		// Validate file size (5MB limit)
		if (file.size > 5 * 1024 * 1024) {
			setTokenImageError("Image size must be less than 5MB.");
			return;
		}

		try {
			const dataUrl = await new Promise<string>((resolve, reject) => {
				const reader = new FileReader();
				reader.onload = (e) => {
					const result = e.target?.result;
					if (!result || typeof result !== "string") {
						reject(new Error("Invalid image data."));
						return;
					}
					resolve(result);
				};
				reader.onerror = () => reject(new Error("Failed to read image file."));
				reader.readAsDataURL(file);
			});

			const metadataBase = buildTokenMetadataBase();
			const iconBudget = Math.max(64, calculateIconBudget(metadataBase));

			const conversionAttempts = [
				{ maxDimension: 128, webpQuality: 0.75 },
				{ maxDimension: 96, webpQuality: 0.65 },
				{ maxDimension: 72, webpQuality: 0.55 },
				{ maxDimension: 48, webpQuality: 0.45 }
			];

			let chosenIcon: TokenIconPayload | null = null;
			let chosenResult: Awaited<ReturnType<typeof convertImageSmart>> | null =
				null;

			for (const options of conversionAttempts) {
				try {
					const result = await convertImageSmart(dataUrl, {
						...options,
						maxSize: iconBudget
					});
					const payload: TokenIconPayload =
						result.format === "svg"
							? { format: "svg", data: result.data }
							: { format: "raster", data: result.data, mimeType: "image/webp" };

					const { fits } = doesIconFitMetadata(metadataBase, payload);
					if (fits) {
						chosenIcon = payload;
						chosenResult = result;
						break;
					}
				} catch (conversionError) {
					secureLogger.warn(
						"CreateToken: icon conversion attempt failed",
						conversionError
					);
				}
			}

			if (!chosenIcon || !chosenResult) {
				if (mountedRef.current) {
					setUploadedImage(null);
					setUploadedIconPayload(null);
					setTokenImageError(
						"Image is too large to fit in token metadata. Using fallback icon."
					);
				}
				return;
			}

			if (!mountedRef.current) {
				return;
			}

			setUploadedImage(getIconUrlFromResult(chosenResult));
			setUploadedIconPayload(chosenIcon);
			setTokenImageError(null);
		} catch (error) {
			secureLogger.error("Error uploading image:", error);
			if (mountedRef.current) {
				setUploadedImage(null);
				setUploadedIconPayload(null);
				setTokenImageError("Failed to upload image.");
			}
		}
	};

	// Handle image button click (upload or delete)
	const handleImageButtonClick = () => {
		if (uploadedImage) {
			setUploadedImage(null);
			setUploadedIconPayload(null);
			setTokenImageError(null);
			if (fileInputRef.current) {
				fileInputRef.current.value = "";
			}
		} else {
			fileInputRef.current?.click();
		}
	};

	const prepareCreateToken = React.useCallback((): { payload: CreateTokenPayload; review: CreateTokenReviewData } | null => {
		if (!client) {
			setErrors({ form: "Connect your wallet before creating a token." });
			secureLogger.warn("CreateToken: prepare called without client");
			return null;
		}

		const validationResult = Schema.validateEither(TokenCreationFormSchema)({
			name: tokenName,
			ticker: tokenTicker,
			supply: tokenSupply,
			decimals: tokenDecimals,
			access: tokenAccess
		});

		if (Either.isLeft(validationResult)) {
			const nextErrors: typeof errors = {};
			const formatted = ParseResult.ArrayFormatter.formatErrorSync(validationResult.left);
			for (const issue of formatted) {
				const path = issue.path;
				if (path.length > 0) {
					const field = String(path[0]);
					if (
						field === "name" ||
						field === "ticker" ||
						field === "supply" ||
						field === "decimals"
					) {
						nextErrors[field] = issue.message;
					}
				}
			}
			setErrors(nextErrors);
			return null;
		}

		const { name, ticker, supply, decimals: decimalsStr, access } = validationResult.right;
		const decimals = Number.parseInt(decimalsStr, 10);
		const trimmedName = name.trim();
		const tickerValue = ticker.trim();
		const actualSupply = BigInt(supply) * BigInt(10) ** BigInt(decimals);

		const metadataBase: TokenCreationMetadataDraft = {
			v: "2",
			ticker: tickerValue || "TOKEN",
			decimalPlaces: decimals,
			accessMode: access
		};

		if (trimmedName) {
			metadataBase.name = trimmedName;
		}

		let iconDataForCreate:
			| { type: "svg"; svgData: string }
			| { type: "image"; imageData: string }
			| undefined;

		if (uploadedIconPayload) {
			const { fits, size } = doesIconFitMetadata(metadataBase, uploadedIconPayload);
			if (!fits) {
				setTokenImageError(
					"Token metadata exceeds the 5,464-character limit. Please use a smaller icon."
				);
				return null;
			}

			secureLogger.debug("Metadata size after icon attachment", {
				metadataSize: size,
				limit: METADATA_CHAR_LIMIT
			});

			if (uploadedIconPayload.format === "svg") {
				iconDataForCreate = {
					type: "svg",
					svgData: uploadedIconPayload.data
				};
			} else {
				const mimeType = uploadedIconPayload.mimeType ?? "image/webp";
				const dataUrl = `data:${mimeType};base64,${uploadedIconPayload.data}`;
				iconDataForCreate = { type: "image", imageData: dataUrl };
			}
		} else {
			const baseSize = calculateMetadataSize(metadataBase);
			if (baseSize > METADATA_CHAR_LIMIT) {
				setTokenImageError("Token metadata exceeds the 5,464-character limit.");
				return null;
			}
		}

		const payload: CreateTokenPayload = {
			name: trimmedName,
			ticker: tickerValue,
			access,
			decimals,
			initialSupply: actualSupply,
			iconDataForCreate
		};

		const review: CreateTokenReviewData = {
			name: trimmedName,
			ticker: tickerValue,
			access,
			decimals,
			supply: formatTokenAmountWithCommas(actualSupply, decimals),
			supplyBaseUnits: actualSupply,
			iconPreview: uploadedImage
		};

		setErrors({});
		return { payload, review };
	}, [
		client,
		tokenName,
		tokenTicker,
		tokenSupply,
		tokenDecimals,
		tokenAccess,
		uploadedIconPayload,
		uploadedImage,
		doesIconFitMetadata
	]);

	const handleReview: React.FormEventHandler<HTMLFormElement> = (event) => {
		event.preventDefault();
		const prepared = prepareCreateToken();
		if (!prepared) {
			return;
		}
		setPendingPayload(prepared.payload);
		setReviewData(prepared.review);
		setResultTokenAddress(null);
		setResultMessage(null);
		successHandledRef.current = false;
		goToStep("review");
	};

	const submitCreateToken = React.useCallback(
		async (payloadOverride?: CreateTokenPayload) => {
			const targetPayload = payloadOverride ?? pendingPayload;

			if (!client || !targetPayload) {
				setErrors({ form: "Unable to create token. Please review and try again." });
				goToStep("form");
				return;
			}

			setTokenLoading(true);
			setErrors({});
			goToStep("processing");

			try {
				const result = await createTokenWithMetadata({
					client,
					name: targetPayload.name,
					initialSupply: targetPayload.initialSupply,
					ticker: targetPayload.ticker,
					decimalPlaces: targetPayload.decimals,
					accessMode: targetPayload.access,
					icon: targetPayload.iconDataForCreate
				});

				secureLogger.info("Token creation successful", {
					tokenAddress: result.tokenAddress
				});

				// Send optimistic history record
				try {
					const network = await chrome.storage.local.get("network");
					const session = await chrome.storage.local.get("session");
					const sessionAccountAddress = (session.session as { accountKey?: string })?.accountKey;

					const ownerAddress = accountAddress || sessionAccountAddress;
					const networkValue = network.network;

					if (ownerAddress && (networkValue === "test" || networkValue === "main")) {
						const optimisticRecord = createOptimisticHistoryEntry(
							networkValue,
							ownerAddress,
							result.transactionHash,
							{
								type: OPERATION_TYPES.CREATE_IDENTIFIER,
								token: result.tokenAddress
							},
							result.tokenAddress
						);

						void chrome.runtime.sendMessage({
							type: "TRANSACTION_SUBMITTED",
							transactionHash: result.transactionHash,
							timestamp: Date.now(),
							optimisticRecord
						});
					}
				} catch (error) {
					secureLogger.warn(
						"Failed to send optimistic record for token creation",
						error
					);
				}

				// Reset form on success
				setTokenName("");
				setTokenTicker("");
				setTokenSupply("");
				setTokenDecimals("9");
				setTokenAccess("public");
				setUploadedImage(null);
				setUploadedIconPayload(null);
				setTokenImageError(null);
				if (fileInputRef.current) {
					fileInputRef.current.value = "";
				}

				setResultTokenAddress(result.tokenAddress);
				setResultMessage("Token created successfully.");
				showToast("Token created successfully!", "success");
				goToStep("success");
			} catch (error) {
				secureLogger.error("Error creating token", error);
				const message =
					error instanceof Error && error.message
						? error.message
						: "Failed to create token. Please try again.";
				showToast(message, "error");
				setErrors({ form: message });
				goToStep("review");
			} finally {
				if (mountedRef.current) {
					setTokenLoading(false);
					setPassword("");
				}
			}
		},
		[accountAddress, client, goToStep, mountedRef, pendingPayload]
	);

	const handleConfirm = React.useCallback(() => {
		if (!pendingPayload) {
			setErrors({ form: "Review the token details before creating." });
			goToStep("form");
			return;
		}

		if (requirePasswordPerTransaction) {
			goToStep("password");
			return;
		}

		void submitCreateToken(pendingPayload);
	}, [goToStep, pendingPayload, requirePasswordPerTransaction, submitCreateToken]);

	const handlePasswordSubmit: React.FormEventHandler<HTMLFormElement> = async (event) => {
		event.preventDefault();
		if (!password.trim()) {
			setErrors({ password: "Password is required." });
			return;
		}
		setErrors({});
		setTokenLoading(true);

		try {
			const result = await unlockSession(password.trim());
			if (!result.success) {
				setErrors({ password: result.error || "Unable to unlock wallet." });
				setTokenLoading(false);
				return;
			}
			await submitCreateToken(pendingPayload ?? undefined);
		} catch (error) {
			secureLogger.error("Failed to unlock session for token creation", error);
			setErrors({ password: "Unable to unlock session. Try again." });
			setTokenLoading(false);
		}
	};

	const handleViewCreatedToken = React.useCallback(() => {
		if (resultTokenAddress && onSuccess) {
			onSuccess(resultTokenAddress);
			return;
		}

		if (onBack) {
			onBack();
		}
	}, [onBack, onSuccess, resultTokenAddress]);

	React.useEffect(() => {
		if (step === "success" && resultTokenAddress && !successHandledRef.current) {
			successHandledRef.current = true;
			if (onSuccess) {
				onSuccess(resultTokenAddress);
			}
		}
	}, [onSuccess, resultTokenAddress, step]);

	// Build footer content
	const footerContent = React.useMemo(() => {
		if (step === "form") {
			return (
				<ActionButton
					type="submit"
					form={formId}
					label="Review token"
					icon={<Sparkles size={16} />}
					variant="primary"
					fullWidth
					disabled={!canReview}
				/>
			);
		}

		if (step === "review") {
			return (
				<ActionButton
					label="Create token"
					icon={tokenLoading ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />}
					variant="primary"
					fullWidth
					onClick={handleConfirm}
					disabled={tokenLoading}
				/>
			);
		}

		if (step === "password") {
			return (
				<ActionButton
					label={tokenLoading ? "Unlocking..." : "Unlock & Create"}
					icon={tokenLoading ? <Loader2 size={18} className="animate-spin" /> : <LockKeyhole size={18} />}
					variant="primary"
					fullWidth
					type="submit"
					form="password-form"
					disabled={tokenLoading || !password.trim()}
				/>
			);
		}

		if (step === "processing") {
			return null;
		}

		if (step === "success") {
			return (
				<ActionButton
					label="View in Manage Tokens"
					icon={<CheckCircle2 size={18} />}
					variant="primary"
					fullWidth
					onClick={handleViewCreatedToken}
				/>
			);
		}

		return null;
	}, [
		step,
		isFeeEnabled,
		feeLoading,
		feeError,
		displayFee,
		formId,
		canReview,
		tokenLoading,
		handleConfirm,
		password,
		handleViewCreatedToken
	]);

	React.useEffect(() => {
		if (onFooterChange) {
			onFooterChange(footerContent);
		}
	}, [onFooterChange, footerContent]);

	const progress = React.useMemo(() => {
		const progressSteps: readonly CreateTokenStep[] = requirePasswordPerTransaction
			? CREATE_TOKEN_FLOW
			: CREATE_TOKEN_FLOW.filter((value) => value !== 'password');

		const currentIndex = progressSteps.indexOf(step);
		if (currentIndex === -1) {
			return 0;
		}

		if (progressSteps.length <= 1) {
			return 100;
		}

		return Math.round(((currentIndex + 1) / progressSteps.length) * 100);
	}, [requirePasswordPerTransaction, step]);

	React.useEffect(() => {
		if (!onProgressChange) {
			return;
		}

		onProgressChange(progress);
		return () => onProgressChange(null);
	}, [onProgressChange, progress]);

	const renderStep = (stepToRender: CreateTokenStep) => {
		if (stepToRender === "form") {
			return (
				<form
					id={formId}
					className="page-form developer-form token-form"
					onSubmit={handleReview}
					ref={formRef}
				>
					<PopupPageHeader
						title="Create Token"
						subtitle="Define supply, precision and access controls"
					/>
					<div className="token-form-fields">
						{/* Upload Preview Row - Integrated Design */}
						<div className="upload-preview-row">
							<div className="upload-preview-container">
								{/* Clickable Icon Circle */}
								<button
									type="button"
									className="icon-circle icon-circle--clickable"
									onClick={handleImageButtonClick}
									disabled={tokenLoading}
									aria-label={
										uploadedImage ? "Delete token icon" : "Upload token icon"
									}
								>
									{uploadedImage ? (
										<>
											<img
												src={uploadedImage}
												alt="Token icon preview"
												className="uploaded-image"
											/>
											<div className="icon-circle-overlay">
												<Trash2 size={24} />
											</div>
										</>
									) : (
										<div className="upload-placeholder-wrapper">
											<Upload size={24} className="upload-placeholder" />
										</div>
									)}
								</button>

								{/* Hidden file input */}
								<input
									ref={fileInputRef}
									type="file"
									accept="image/*"
									onChange={handleImageUpload}
									disabled={tokenLoading}
									className="hidden-file-input"
									aria-label="Token icon image upload"
								/>
							</div>

							{/* Token Image Upload/Remove Button */}
							<div className="upload-actions">
								<p className="upload-hint">
									SVG recommended. Max 5MB.
								</p>
							</div>

							{/* Upload error message */}
							{tokenImageError && (
								<div className="upload-error" role="alert">
									{tokenImageError}
								</div>
							)}
						</div>

						{/* Token Details Fields */}
						<div className="token-details-grid">
							{/* Token Name and Ticker Row */}
							<div className="create-token-row">
								{/* Token Name */}
								<div className="token-detail-field create-token-field--name">
									<h3 className="send-section-title">Token Name</h3>
									<div className={`tip-input-wrapper ${errors.name ? "input-error" : ""}`}>
										<input
											type="text"
											value={tokenName}
											onChange={(e) => {
												setTokenName(e.target.value);
												clearFieldError("name");
											}}
											maxLength={32}
											disabled={tokenLoading}
											placeholder="Keeta Demo Token"
											className={`tip-input ${errors.name ? "input-error-text" : ""}`}
										/>
									</div>
									{errors.name && <p className="field-error">{errors.name}</p>}
								</div>

								{/* Token Ticker */}
								<div className="token-detail-field create-token-field--symbol">
									<h3 className="send-section-title">Ticker</h3>
									<div className={`tip-input-wrapper ${errors.ticker ? "input-error" : ""}`}>
										<input
											type="text"
											value={tokenTicker}
											onChange={(e) => {
												const value = e.target.value.toUpperCase();
												const filteredValue = value.replace(/[^A-Z0-9]/g, "");
												if (filteredValue !== tokenTicker) {
													setTokenTicker(filteredValue);
												}
												clearFieldError("ticker");
											}}
											maxLength={4}
											disabled={tokenLoading}
											placeholder="DEMO"
											className={`tip-input ${errors.ticker ? "input-error-text" : ""}`}
										/>
									</div>
									{errors.ticker && (
										<p className="field-error">{errors.ticker}</p>
									)}
								</div>
							</div>
						</div>

						{/* Supply and Decimals Row */}
						<div className="create-token-row">
							{/* Supply Field */}
							<div className="token-detail-field create-token-field--supply">
								<h3 className="send-section-title">Initial Supply</h3>
								<div
									className={`tip-input-wrapper ${errors.supply ? "input-error" : ""}`}
								>
									<input
										type="text"
										inputMode="decimal"
										value={tokenSupply.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}
										onChange={(e) => {
											const rawValue = e.target.value
												.replace(/,/g, "")
												.replace(/[^0-9.]/g, "");
											setTokenSupply(rawValue);
											clearFieldError("supply");
										}}
										disabled={tokenLoading}
										placeholder="Amount"
										className={`tip-input ${errors.supply ? "input-error-text" : ""}`}
									/>
								</div>
								{errors.supply && (
									<p className="field-error">{errors.supply}</p>
								)}
							</div>

							{/* Decimals Field */}
							<div className="token-detail-field create-token-field--decimals">
								<h3 className="send-section-title">Decimals</h3>
								<div
									className={`tip-input-wrapper ${errors.decimals ? "input-error" : ""}`}
								>
									<input
										type="text"
										inputMode="numeric"
										value={tokenDecimals}
										onChange={(e) => {
											const val = e.target.value.replace(/[^0-9]/g, "");
											setTokenDecimals(val);
											clearFieldError("decimals");
										}}
										disabled={tokenLoading}
										placeholder="9"
										className={`tip-input ${errors.decimals ? "input-error-text" : ""}`}
									/>
								</div>
								{errors.decimals && (
									<p className="field-error">{errors.decimals}</p>
								)}
							</div>
						</div>

						{/* Access Mode */}
						<div className="access-mode-section">
							<h3 className="send-section-title">Access Mode</h3>
							<div className="access-mode-toggle">
								<div
									className={`toggle-background ${tokenAccess === "private" ? "toggle-left" : "toggle-right"}`}
								/>
								<Button
									type="button"
									onClick={() => setTokenAccess("private")}
									disabled={tokenLoading}
									className={`toggle-button ${tokenAccess === "private" ? "toggle-active" : "toggle-inactive"}`}
									variant="surface"
								>
									Private
								</Button>
								<Button
									type="button"
									onClick={() => setTokenAccess("public")}
									disabled={tokenLoading}
									className={`toggle-button ${tokenAccess === "public" ? "toggle-active" : "toggle-inactive"}`}
									variant="surface"
								>
									Public
								</Button>
							</div>
						</div>

						<div
							className="send-form-error"
							role="alert"
							aria-live="polite"
							aria-atomic="true"
						>
							{errors.form ?? ""}
						</div>
					</div>
				</form>
			);
		}

		if (stepToRender === "review" && reviewData) {
			return (
				<div className="send-review">
					<PopupPageHeader
						title="Review Token"
						subtitle="Review token details before creating"
					/>
					<div className="send-review-container">
						<section className="send-review-section">
							<div className="send-review-list">
								<div className="send-review-list-item">
									<span className="send-review-label">Owner</span>
									<div className="send-review-value-group">
										<span className="send-review-value">{walletName}</span>
										<div className="send-review-address">
											<Wallet size={14} className="wallet-icon" />
											<span className="send-review-subvalue">
												{accountAddress ? shortAddress(accountAddress) : "Not connected"}
											</span>
										</div>
									</div>
								</div>

								<div className="send-review-list-item">
									<span className="send-review-label">Token Name</span>
									<div className="send-review-value-group">
										<AutoFitText className="send-review-value send-review-value--name">
											{reviewData.name}
										</AutoFitText>
									</div>
								</div>

								<div className="send-review-list-item">
									<span className="send-review-label">Ticker</span>
									<div className="send-review-value-group">
										<span className="send-review-value send-review-value--number">{reviewData.ticker}</span>
									</div>
								</div>

								<div className="send-review-list-item">
									<span className="send-review-label">Supply</span>
									<div className="send-review-value-group">
										<span className="send-review-value send-review-value--number">{reviewData.supply}</span>
									</div>
								</div>

								<div className="send-review-list-item">
									<span className="send-review-label">Decimals</span>
									<div className="send-review-value-group">
										<span className="send-review-value">{reviewData.decimals}</span>
									</div>
								</div>

								<div className="send-review-list-item">
									<span className="send-review-label">Access</span>
									<div className="send-review-value-group">
										<span className="send-review-value">
											{reviewData.access === "private" ? "Private (restricted)" : "Public"}
										</span>
									</div>
								</div>

								<div className="send-review-list-item">
									<span className="send-review-label">Icon</span>
									<div className="send-review-value-group">
										<div className="send-review-token-horizontal">
											<div className="send-review-token-icon">
												{reviewData.iconPreview ? (
													<img src={reviewData.iconPreview} alt="Token icon preview" />
												) : (
													<div className="send-review-token" aria-hidden="true">
														{reviewData.ticker.slice(0, 2).toUpperCase()}
													</div>
												)}
											</div>
										</div>
									</div>
								</div>
							</div>
						</section>
						{errors.form ? (
							<p className="field-error" role="alert" aria-live="polite">
								{errors.form}
							</p>
						) : null}
					</div>
				</div>
			);
		}

		if (stepToRender === "password") {
			return (
				<form className="send-password" onSubmit={handlePasswordSubmit} id="password-form">
					<PopupPageHeader
						title="Confirm Password"
						subtitle="Enter your password to continue"
					/>
					<div className="send-password-content">
						<div className="send-password-center">
							<div className="send-password-input-wrapper">
								<div className="send-password-header">
									<h2 className="send-review-title">Confirm password</h2>
									<p className="send-review-subtitle">
										This extra step is required because "Password per transaction" is enabled in your wallet settings.
									</p>
								</div>

								<h3 className="send-section-title">Password</h3>
								<div className="password-input-container">
									<Input
										type={showPassword ? "text" : "password"}
										className="glass-input input-full"
										placeholder="Enter password"
										value={password}
										onChange={(e) => setPassword(e.target.value)}
										autoComplete="current-password"
									/>
									<Button
										type="button"
										className="password-toggle-btn"
										onClick={() => setShowPassword((value) => !value)}
										aria-label={showPassword ? "Hide password" : "Show password"}
										variant="surface"

									>
										{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
									</Button>
								</div>
								{errors.password ? (
									<span className="send-field-error" role="alert">
										{errors.password}
									</span>
								) : null}
							</div>
						</div>
					</div>
				</form>
			);
		}

		if (stepToRender === "processing") {
			return (
				<div className="send-processing" role="status" aria-live="polite">
					<div className="send-processing-content">
						<div className="send-processing-visual">
							{processingVideoError ? (
								<div className="send-processing-fallback" role="img" aria-label="Keeta avatar">
									KEETA
								</div>
							) : (
								<video
									className="send-processing-video"
									autoPlay
									loop
									muted
									playsInline
									onError={() => setProcessingVideoError(true)}
									onLoadedData={() => setProcessingVideoError(false)}
								>
									<source src={PROCESSING_AVATAR_URL} type="video/mp4" />
									Your browser does not support the video tag.
								</video>
							)}
						</div>
					</div>
				</div>
			);
		}

		if (stepToRender === "success") {
			return (
				<div className="send-result" role="status" aria-live="polite">
					<div className="send-result-content">
						<div className="send-result-icon">
							<CheckCircle2 size={48} />
						</div>
						<h2 className="send-result-title">Token Created</h2>
						<p className="send-result-description">{resultMessage ?? "Token created successfully."}</p>
						<p className="send-result-hint">Tap the button below to open the token overview.</p>
					</div>
				</div>
			);
		}

		return null;
	};

	const getStepTitle = (value: CreateTokenStep): string => {
		switch (value) {
			case "review":
				return "Review Token";
			case "password":
				return "Confirm Password";
			case "processing":
				return "Creating Token";
			case "success":
				return "Token Created";
			case "form":
			default:
				return "Create Token";
		}
	};

	const getStepSubtitle = (value: CreateTokenStep): string => {
		switch (value) {
			case "review":
				return "Review token details before creating.";
			case "password":
				return "Enter your password to continue.";
			case "processing":
				return "Please wait while your token is being created.";
			case "success":
				return "You can manage this token from the dashboard.";
			case "form":
			default:
				return "Define supply, precision, and access controls.";
		}
	};

	const stageClasses = ["send-flow-stage", "sliding-stage"];
	if (isStepAnimating) stageClasses.push("send-flow-stage--animating", "sliding-stage--animating");
	if (isInstant) stageClasses.push("sliding-stage--instant");

	const currentTitle = getStepTitle(step);
	const currentSubtitle = getStepSubtitle(step);
	const previousTitle = previousStep ? getStepTitle(previousStep) : currentTitle;
	const previousSubtitle = previousStep ? getStepSubtitle(previousStep) : currentSubtitle;

	return (
		<div className="create-token-content developer-content--create-token token-form-layout">
			<div className={stageClasses.join(" ")} data-direction={stepDirection}>
				<div className="sliding-panel sliding-panel--current">
					<div className="create-token-shell">
						{renderStep(step)}
					</div>
				</div>
				{isStepAnimating && previousStep ? (
					<div className="sliding-panel sliding-panel--previous">
						<div className="create-token-shell">
							{renderStep(previousStep)}
						</div>
					</div>
				) : null}
			</div>
		</div>
	);
};

export default CreateToken;
