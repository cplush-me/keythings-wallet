import React from "react";
import { Loader2, Sparkles, Upload, Trash2 } from "lucide-react";
import { z } from "zod";
import { useUserClient } from "~/lib/use-user-client";
import { useMountedRef } from "~/lib/use-mounted-ref";
import { createTokenWithMetadata } from "~/lib/token-creation";
import { useTokenOperationFeeQuote } from "~/lib/use-token-operation-fee-quote";
import { Button } from "~/components/ui";
import ActionButton from "./components/ActionButton";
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

type TokenCreationMetadataDraft = TokenMetadataV2;

type TokenIconPayload =
	| { format: "svg"; data: string }
	| { format: "raster"; data: string; mimeType?: string };

type CreateTokenProps = {
	onBack?: () => void;
	onFooterChange?: (footer: React.ReactNode) => void;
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
const CreateToken: React.FC<CreateTokenProps> = ({ onBack, onFooterChange }) => {
	const { client } = useUserClient();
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
		form?: string;
	}>({});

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

	// Handle token creation
	const handleCreateToken = React.useCallback(
		async (event: React.FormEvent) => {
			event.preventDefault();
			if (!client) {
				setErrors({ form: "Connect your wallet before creating a token." });
				secureLogger.warn("handleCreateToken aborted: no client");
				return;
			}

			setTokenLoading(true);
			setErrors({});

			try {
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
					return;
				}

				const { name, ticker, supply, decimals, access } =
					validationResult.data;

				// Convert the user-entered supply to base units by applying the decimals
				const actualSupply = BigInt(supply) * BigInt(10) ** BigInt(decimals);

				const metadataBase: TokenCreationMetadataDraft = {
					v: "2",
					ticker,
					decimalPlaces: decimals,
					accessMode: access,
					name
				};

				let iconDataForCreate:
					| { type: "svg"; svgData: string }
					| { type: "image"; imageData: string }
					| undefined;

				if (uploadedIconPayload) {
					const { fits, size } = doesIconFitMetadata(
						metadataBase,
						uploadedIconPayload
					);
					if (!fits) {
						setTokenImageError(
							"Token metadata exceeds the 5,464-character limit. Please use a smaller icon."
						);
						return;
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
					// No icon selected - ensure base metadata still fits
					const baseSize = calculateMetadataSize(metadataBase);
					if (baseSize > METADATA_CHAR_LIMIT) {
						setTokenImageError(
							"Token metadata exceeds the 5,464-character limit."
						);
						return;
					}
				}

				// Create the token using the shared helper (expects param object)
				secureLogger.debug("Calling createTokenWithMetadata with params", {
					name,
					initialSupply: actualSupply.toString(),
					ticker,
					decimalPlaces: decimals,
					accessMode: access,
					hasIcon: !!iconDataForCreate
				});

				const result = await createTokenWithMetadata({
					client,
					name,
					initialSupply: actualSupply,
					ticker,
					decimalPlaces: decimals,
					accessMode: access,
					icon: iconDataForCreate
					// kisMetadata removed as we are using V2 flattened structure handled by buildMetadata
				});

				secureLogger.info("Token creation successful", {
					tokenAddress: result.tokenAddress
				});

				// Send optimistic history record
				try {
					const network = await chrome.storage.local.get("network");
					const session = await chrome.storage.local.get("session");
					const accountAddress = (session.session as { accountKey?: string })
						?.accountKey;

					if (accountAddress && network.network) {
						void chrome.runtime.sendMessage({
							type: "TRANSACTION_SUBMITTED",
							transactionHash: result.transactionHash,
							timestamp: Date.now(),
							optimisticRecord: {
								network: network.network,
								accountAddress,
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

				// Navigate back to dashboard
				if (onBack) {
					onBack();
				}
			} catch (error) {
				secureLogger.error("Error creating token", error);
				setErrors({ form: "Failed to create token. Please try again." });
			} finally {
				if (mountedRef.current) {
					setTokenLoading(false);
				}
			}
		},
		[
			client,
			tokenName,
			tokenTicker,
			tokenSupply,
			tokenDecimals,
			tokenAccess,
			uploadedIconPayload,
			mountedRef,
			onBack,
			doesIconFitMetadata
		]
	);

	// Build footer content
	const footerContent = React.useMemo(
		() => (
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
					label={tokenLoading ? "Creating..." : "Create token"}
					icon={
						tokenLoading ? (
							<Loader2 size={16} className="animate-spin" />
						) : (
							<Sparkles size={16} />
						)
					}
					variant="primary"
					fullWidth
					disabled={tokenLoading || !tokenName || !tokenTicker || !tokenSupply}
				/>
			</>
		),
		[
			isFeeEnabled,
			feeLoading,
			feeError,
			displayFee,
			tokenLoading,
			tokenName,
			tokenTicker,
			tokenSupply,
			formId
		]
	);

	React.useEffect(() => {
		if (onFooterChange) {
			onFooterChange(footerContent);
		}
	}, [onFooterChange, footerContent]);

	return(
		<div className="create-token-content developer-content--create-token token-form-layout">
			<div className="unified-page-header token-form-header">
				<h1>Create Token</h1>
				<p>Define supply, precision, and access controls.</p>
			</div>
			<div className="token-form-body">
				<form
					id={formId}
					className="developer-form token-form"
					onSubmit={handleCreateToken}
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
												decimalPlaces: Number(tokenDecimals) || 8,
												accessMode: tokenAccess,
												v: "2",
												icon: rawBase64Data,
												iconType:
													uploadedImage.split(";")[0].split(":")[1] ||
													"image/webp"
											};
											const metadataJson = JSON.stringify(metadataV2);
											kisBase64Length = btoa(metadataJson).length;
											isOverLimit = kisBase64Length > 5464;
										}

										return(
											<span
												className={`upload-metadata-size ${isOverLimit ? "upload-metadata-size--error" : uploadedImage ? "upload-metadata-size--success" : ""}`}
											>
												{uploadedImage
													? isOverLimit
														? "Image exceeds limit"
														: "Image uploaded"
													: "No image uploaded"}
											</span>
										);
									})()}
								</div>
							</div>
						</div>

						{/* Error Display */}
						{tokenImageError ? (
							<p className="field-error" role="alert">
								{tokenImageError}
							</p>
						) : null}

						{/* Token Name and Symbol Row */}
						{errors.form ? (
							<p className="field-error" role="alert">
								{errors.form}
							</p>
						) : null}
						<div className="create-token-row">
							<div className="create-token-field create-token-field--name">
								<h3 className="send-section-title">Token Name</h3>
								<div
									className={`tip-input-wrapper ${errors.name ? "input-error" : ""}`}
								>
									<input
										value={tokenName}
										onChange={(e) => {
											setTokenName(e.target.value);
											clearFieldError("name");
										}}
										disabled={tokenLoading}
										placeholder="Enter token name"
										className={`tip-input ${errors.name ? "input-error-text" : ""}`}
									/>
								</div>
								{errors.name && <p className="field-error">{errors.name}</p>}
							</div>

							<div className="create-token-field create-token-field--ticker">
								<h3 className="send-section-title">Token Ticker</h3>
								<div
									className={`tip-input-wrapper ${errors.ticker ? "input-error" : ""}`}
								>
									<input
										value={tokenTicker}
										onChange={(e) => {
											const upperValue = e.target.value.toUpperCase();
											// Restrict input to uppercase alphanumeric characters for compatibility
											const filteredValue = upperValue.replace(
												/[^A-Z0-9]/g,
												""
											);
											setTokenTicker(filteredValue);

											if (/[0-9]/.test(filteredValue)) {
												setErrors((prev) => ({
													...prev,
													ticker: "Token ticker must be letters only (A-Z)."
												}));
											} else {
												clearFieldError("ticker");
											}
										}}
										onBlur={() => {
											// Re-run sanitization on blur to catch pasted characters
											const filteredValue = tokenTicker.replace(
												/[^A-Z0-9]/g,
												""
											);
											if (filteredValue !== tokenTicker) {
												setTokenTicker(filteredValue);
											}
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
										pattern="[0-9,]*\\.?[0-9]*"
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
					</div>
				</form>
			</div>

			{!onFooterChange && footerContent && (
				<div className="pinned-actions pinned-actions--footer token-form-actions">
					<div className="pinned-actions-inner">{footerContent}</div>
				</div>
			)}
		</div>
	);
};

export default CreateToken;
