import React from "react";
import { CheckCircle2, Eye, EyeOff, Loader2, LockKeyhole, Sparkles, Upload, Trash2, Wallet } from "lucide-react";
import { z } from "zod";
import { useUserClient } from "~/lib/use-user-client";
import { useKeeta } from "~/lib/keeta-provider";
import { useMountedRef } from "~/lib/use-mounted-ref";
import { createTokenWithMetadata } from "~/lib/token-creation";
import { useTokenOperationFeeQuote } from "~/lib/use-token-operation-fee-quote";
import { getActiveWalletName } from "~/lib/wallet-info";
import { getWalletSettings } from "~/lib/settings";
import { useSlidingPanels, SLIDING_PANEL_TRANSITION_DURATION } from "./hooks/useSlidingPanels";
import { Button, Input } from "~/components/ui";
import ActionButton from "./components/ActionButton";
import AutoFitText from "./components/AutoFitText";
import { secureLogger } from "~/lib/secure-logger";
import { convertImageSmart, getIconUrlFromResult } from "~/lib/image-to-svg";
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

type TokenCreationMetadataDraft = TokenMetadataV2;

type TokenIconPayload =
        | { format: "svg"; data: string }
        | { format: "raster"; data: string; mimeType?: string };

const shortAddress = (value: string): string =>
        value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

const PROCESSING_AVATAR_URL = new URL("../../../../icons/processing-animation.mp4", import.meta.url).href;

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
        onSuccess?: (tokenAddress: string) => void;
};

const TokenCreationFormSchema = z.object({
	name: z.string().trim().min(1, "Token name is required."),
	ticker: z
		.string()
		.trim()
		.min(1, "Token ticker is required.")
		.max(4, "Token ticker must be between 1 and 4 characters.")
		.regex(/^[A-Z]+$/, "Token ticker must be letters only (A-Z)."),
	supply: z
		.string()
		.trim()
		.regex(/^[0-9]+$/, "Token supply must be a positive integer.")
		.refine((value) => {
			try {
				return BigInt(value) > 0n;
			} catch {
				return false;
			}
		}, "Token supply must be a positive integer."),
	decimals: z
		.string()
		.trim()
		.regex(
			/^(?:[0-9]|1[0-8])$/,
			"Token decimal places must be between 0 and 18."
		)
		.transform((value) => Number.parseInt(value, 10)),
	access: z.enum(["private", "public"])
});

/**
 * CreateToken content component - displays token creation form.
 */
const CreateToken: React.FC<CreateTokenProps> = ({ onBack, onFooterChange, onSuccess }) => {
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
	const [tokenDecimals, setTokenDecimals] = React.useState("8");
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

			return{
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
                return() => window.removeEventListener("resize", checkOverflow);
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

                return() => {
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
			const formatted = formatTokenAmountWithCommas(raw, baseTokenInfo.decimalPlaces, baseTokenInfo.fieldType);
			return`${formatted} ${baseTokenInfo.ticker}`.trim();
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

                const validationResult = TokenCreationFormSchema.safeParse({
                        name: tokenName,
                        ticker: tokenTicker,
                        supply: tokenSupply,
                        decimals: tokenDecimals,
                        access: tokenAccess
                });

                if (!validationResult.success) {
                        const nextErrors: typeof errors = {};
                        for (const issue of validationResult.error.issues) {
                                const field = issue.path[0];
                                if (
                                        field === "name" ||
                                        field === "ticker" ||
                                        field === "supply" ||
                                        field === "decimals"
                                ) {
                                        nextErrors[field] = issue.message;
                                }
                        }
                        setErrors(nextErrors);
                        return null;
                }

                const { name, ticker, supply, decimals, access } = validationResult.data;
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

                                        if ((accountAddress || sessionAccountAddress) && network.network) {
                                                void chrome.runtime.sendMessage({
                                                        type: "TRANSACTION_SUBMITTED",
                                                        transactionHash: result.transactionHash,
                                                        timestamp: Date.now(),
                                                        optimisticRecord: {
                                                                network: network.network,
                                                                accountAddress: accountAddress || sessionAccountAddress,
                                                                tokenAddress: result.tokenAddress,
                                                                timestamp: Date.now(),
                                                                data: {
                                                                        hash: result.transactionHash,
                                                                        timestamp: Date.now(),
                                                                        type: 3, // CREATE_IDENTIFIER type (approximate)
                                                                        token: result.tokenAddress
                                                                },
                                                                fingerprint: result.transactionHash
                                                        }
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
                                setTokenDecimals("8");
                                setTokenAccess("public");
                                setUploadedImage(null);
                                setUploadedIconPayload(null);
                                setTokenImageError(null);
                                if (fileInputRef.current) {
                                        fileInputRef.current.value = "";
                                }

                                setResultTokenAddress(result.tokenAddress);
                                setResultMessage("Token created successfully.");
                                goToStep("success");
                        } catch (error) {
                                secureLogger.error("Error creating token", error);
                                setErrors({ form: "Failed to create token. Please try again." });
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
                                <>
                                        <div className="operation-fee-row">
                                                <span className="operation-fee-label">Operation Fee:</span>
                                                <span className="operation-fee-value">
                                                        {!isFeeEnabled ? (
                                                                "-"
                                                        ) : feeLoading ? (
                                                                <span
                                                                        className="btn-spinner"
                                                                        role="status"
                                                                        aria-label="Calculating fee"
                                                                />
                                                        ) : feeError ? (
                                                                "Error"
                                                        ) : (
                                                                displayFee ?? "—"
                                                        )}
                                                </span>
                                        </div>
                                        <ActionButton
                                                type="submit"
                                                form={formId}
                                                label="Review token"
                                                icon={<Sparkles size={16} />}
                                                variant="primary"
                                                fullWidth
                                                disabled={!canReview}
                                        />
                                </>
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

        const renderStep = (stepToRender: CreateTokenStep) => {
                if (stepToRender === "form") {
                        return (
                                <div className="token-form-layout">
                                        <div className="token-form-body">
                                                <form
                                                        id={formId}
                                                        className="developer-form token-form"
                                                        onSubmit={handleReview}
                                                        ref={formRef}
                                                >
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

                                                                                {/* Upload info and metadata size below circle */}
                                                                                <div className="upload-info-container">
                                                                                        {/* KIS Data Size Indicator */}
                                                                                        {(() => {
                                                                                                let kisBase64Length = 0;
                                                                                                let isOverLimit = false;

                                                                                                if (uploadedImage) {
                                                                                                        const rawBase64Data = uploadedImage.split(",")[1];
                                                                                                        // V2 Metadata Size Check
                                                                                                        const metadataV2 = {
                                                                                                                ticker: tokenTicker || "TICK",
                                                                                                                accessMode: tokenAccess,
                                                                                                                decimalPlaces:
                                                                                                                        Number.parseInt(tokenDecimals, 10) || 0
                                                                                                        } as Partial<TokenMetadataV2>;

                                                                                                        if (tokenName.trim()) {
                                                                                                                metadataV2.name = tokenName.trim();
                                                                                                        }

                                                                                                        const metadataString = JSON.stringify(metadataV2);
                                                                                                        const metadataBase64 = btoa(metadataString);
                                                                                                        const iconPayload = rawBase64Data || "";
                                                                                                        kisBase64Length = metadataBase64.length + iconPayload.length;
                                                                                                        isOverLimit = kisBase64Length > METADATA_CHAR_LIMIT;
                                                                                                        kisBase64Length = Math.min(
                                                                                                                kisBase64Length,
                                                                                                                METADATA_CHAR_LIMIT + 1
                                                                                                        );
                                                                                                }

                                                                                                return (
                                                                                                        <div
                                                                                                                className={`upload-size ${tokenImageError || isOverLimit ? "upload-size--error" : ""}`}
                                                                                                                aria-live="polite"
                                                                                                        >
                                                                                                                <span>Metadata size:</span>
                                                                                                                <span>
                                                                                                                        {kisBase64Length > 0
                                                                                                                                ? `${kisBase64Length.toLocaleString()} / ${METADATA_CHAR_LIMIT.toLocaleString()}`
                                                                                                                                : "0 / 5,464"}
                                                                                                                </span>
                                                                                                        </div>
                                                                                                );
                                                                                        })()}

                                                                                        {/* Upload error message under KIS size */}
                                                                                        {tokenImageError && (
                                                                                                <div className="upload-error" role="alert">
                                                                                                        {tokenImageError}
                                                                                                </div>
                                                                                        )}
                                                                                </div>
                                                                        </div>

                                                                        {/* Token Image Upload/Remove Button */}
                                                                        <div className="upload-actions">
                                                                                <Button
                                                                                        type="button"
                                                                                        onClick={handleImageButtonClick}
                                                                                        disabled={tokenLoading}
                                                                                        className="upload-button"
                                                                                        variant="surface"
                                                                                        size="compact"
                                                                                >
                                                                                        {uploadedImage ? "Remove icon" : "Upload icon"}
                                                                                </Button>
                                                                                <p className="upload-hint">
                                                                                        SVG recommended. Max 5MB. SVG icon will be converted to inline SVG and auto-optimized.
                                                                                </p>
                                                                        </div>
                                                                </div>

                                                                {/* Token Details Fields */}
                                                                <div className="token-details-grid">
                                                                        {/* Token Name */}
                                                                        <div className="token-detail-field">
                                                                                <div className="token-detail-label">
                                                                                        <h3 className="send-section-title">Token Name</h3>
                                                                                        <span className="token-detail-helper">Visible on dashboards and history</span>
                                                                                </div>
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
                                                                        <div className="token-detail-field">
                                                                                <div className="token-detail-label">
                                                                                        <h3 className="send-section-title">Ticker</h3>
                                                                                        <span className="token-detail-helper">Max 4 letters</span>
                                                                                </div>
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

                                                                {/* Supply and Decimals Row */}
                                                                <div className="create-token-row">
                                                                        <div className="create-token-field create-token-field--supply">
                                                                                <h3 className="send-section-title">Supply</h3>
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
                                                                                                placeholder="Total amount of tokens to be created"
                                                                                                className={`tip-input ${errors.supply ? "input-error-text" : ""}`}
                                                                                        />
                                                                                </div>
                                                                                {errors.supply && (
                                                                                        <p className="field-error">{errors.supply}</p>
                                                                                )}
                                                                        </div>

                                                                        <div className="create-token-field create-token-field--decimals">
                                                                                <h3 className="send-section-title">Decimal Places</h3>
                                                                                <div
                                                                                        className={`tip-input-wrapper ${errors.decimals ? "input-error" : ""}`}
                                                                                >
                                                                                        <input
                                                                                                type="number"
                                                                                                value={tokenDecimals}
                                                                                                onChange={(e) => {
                                                                                                        setTokenDecimals(e.target.value);
                                                                                                        clearFieldError("decimals");
                                                                                                }}
                                                                                                disabled={tokenLoading}
                                                                                                placeholder="8"
                                                                                                min="0"
                                                                                                max="18"
                                                                                                className={`tip-input ${errors.decimals ? "input-error-text" : ""}`}
                                                                                        />
                                                                                </div>
                                                                                {errors.decimals && (
                                                                                        <p className="field-error">{errors.decimals}</p>
                                                                                )}
                                                                        </div>
                                                                </div>

                                                                {/* Divider */}
                                                                <div className="create-token-divider" />

                                                                {/* Access Mode */}
                                                                <div className="access-mode-section">
                                                                        <label className="access-mode-label">Access Mode</label>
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
                                                                                        size="compact"
                                                                                >
                                                                                        Private
                                                                                </Button>
                                                                                <Button
                                                                                        type="button"
                                                                                        onClick={() => setTokenAccess("public")}
                                                                                        disabled={tokenLoading}
                                                                                        className={`toggle-button ${tokenAccess === "public" ? "toggle-active" : "toggle-inactive"}`}
                                                                                        variant="surface"
                                                                                        size="compact"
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
                                        </div>
                                </div>
                        );
                }

                if (stepToRender === "review" && reviewData) {
                        return (
                                <div className="send-review">
                                        <div className="send-review-container">
                                                <section className="send-review-section">
                                                        <div className="send-review-list">
                                                                <div className="send-review-list-item">
                                                                        <span className="send-review-label">From</span>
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
                                                                                <span className="send-review-subvalue">Base units: {reviewData.supplyBaseUnits.toString()}</span>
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
                                                                                        {reviewData.access === "private" ? "Private (restricted)" : "Public (anyone can hold)"}
                                                                                </span>
                                                                        </div>
                                                                </div>

                                                                <div className="send-review-list-item">
                                                                        <span className="send-review-label">Operation Fee</span>
                                                                        <div className="send-review-value-group">
                                                                                <span className="send-review-value">
                                                                                        {!isFeeEnabled
                                                                                                ? "-"
                                                                                                : feeLoading
                                                                                                        ? "Calculating..."
                                                                                                        : feeError
                                                                                                                ? "Error"
                                                                                                                : displayFee ?? "—"}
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
                                                                                        <span className="send-review-value">{reviewData.ticker}</span>
                                                                                </div>
                                                                        </div>
                                                                </div>
                                                        </div>
                                                </section>
                                        </div>
                                </div>
                        );
                }

                if (stepToRender === "password") {
                        return (
                                <form className="send-password" onSubmit={handlePasswordSubmit} id="password-form">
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
                                                                                size="compact"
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
                                                <h2 className="send-processing-title">Creating token</h2>
                                                <p className="send-processing-description">
                                                        Please wait while your token is being created...
                                                </p>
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

        const stageClasses = ["send-flow-stage", "sliding-stage"];
        if (isStepAnimating) stageClasses.push("send-flow-stage--animating", "sliding-stage--animating");
        if (isInstant) stageClasses.push("sliding-stage--instant");

        return (
                <div className="create-token-content developer-content--create-token token-form-layout">
                        <div className="unified-page-header token-form-header">
                                <h1>Create Token</h1>
                                <p>Define supply, precision, and access controls.</p>
                        </div>

                        <div className={stageClasses.join(" ")} data-direction={stepDirection}>
                                <div className="sliding-panel sliding-panel--current">
                                        {renderStep(step)}
                                </div>
                                {isStepAnimating && previousStep ? (
                                        <div className="sliding-panel sliding-panel--previous">
                                                {renderStep(previousStep)}
                                        </div>
                                ) : null}
                        </div>
                </div>
        );
};

export default CreateToken;
