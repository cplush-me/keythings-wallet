/**
 * Image compression utilities for Keeta metadata
 * Ensures images fit within the 5,464 character metadata limit
 */

const METADATA_CHAR_LIMIT = 5464;
const RESERVED_METADATA_OVERHEAD = 200;

export interface CompressionOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  targetSizeBytes?: number;
}

/**
 * Calculate the maximum allowed image data size for metadata
 * Leaves room for other metadata fields (symbol, decimals, supply, access, name)
 */
export function calculateMaxImageSize(): number {
  // Reserve space for other metadata fields (approximately 200 characters)
  const maxImageSize = METADATA_CHAR_LIMIT - RESERVED_METADATA_OVERHEAD;

  // Base64 encoding adds ~33% overhead, so calculate raw image size
  // PNGs are larger, so we might need to be more conservative
  return (Math.floor(maxImageSize * 0.70)); // ~3,800 bytes for image data
}

function calculateOptimalDimensions(
  img: HTMLImageElement,
  maxSizeBytes: number,
  options: CompressionOptions
): { width: number; height: number; quality: number } {
  const { maxWidth = 256, maxHeight = 256, quality: targetQuality = 0.8 } = options;

  // Start with maximum allowed dimensions
  let width = Math.min(img.width, maxWidth);
  let height = Math.min(img.height, maxHeight);

  // Maintain aspect ratio
  const aspectRatio = img.width / img.height;
  if (width / height > aspectRatio) {
    width = height * aspectRatio;
  } else {
    height = width / aspectRatio;
  }

  // Ensure dimensions are integers
  width = Math.floor(width);
  height = Math.floor(height);

  // Estimate file size and adjust quality if needed
  const pixels = width * height;
  const estimatedBytesPerPixel = 3; // RGB
  const estimatedSize = pixels * estimatedBytesPerPixel * targetQuality;

  let quality = targetQuality;
  if (estimatedSize > maxSizeBytes) {
    // Reduce quality to fit within size limit
    quality = Math.max(0.1, (maxSizeBytes / estimatedSize) * targetQuality);
  }

  return ({ width, height, quality });
}

/**
 * Compress an image to fit within the metadata size limit
 */
export function compressImageForMetadata(
  file: File,
  options: CompressionOptions = {}
): Promise<string> {
  return (new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      reject(new Error('Failed to get canvas context'));
      return;
    }

    const img = new Image();

    img.onload = () => {
      try {
        // Calculate optimal dimensions to fit within size limit
        const maxImageSize = calculateMaxImageSize();
        const { width, height } = calculateOptimalDimensions(img, maxImageSize, options);

        // Set canvas dimensions
        canvas.width = width;
        canvas.height = height;

        // Draw the image (no background fill to preserve transparency)
        ctx.drawImage(img, 0, 0, width, height);

        // Convert to base64 with WebP for better compression and quality control
        let quality = options.quality || 0.8;
        let compressedDataUrl = canvas.toDataURL('image/webp', quality);
        let base64Data = compressedDataUrl.split(',')[1];

        // Calculate ACTUAL final metadata size (what goes to blockchain)
        // This accounts for full JSON structure, not just image + overhead estimate
        const calculateActualMetadataSize = (imageBase64: string): number => {
          const metadata = {
            v: '2',
            ticker: 'TEST',  // Placeholder - actual ticker varies but similar length
            decimalPlaces: 8,
            accessMode: 'public',
            icon: imageBase64,
            iconType: 'image/webp'
          };
          return btoa(JSON.stringify(metadata)).length;
        };

        let metadataSize = calculateActualMetadataSize(base64Data);
        const MAX_METADATA_SIZE = 5464;  // Keeta blockchain limit

        // Progressive compression: reduce quality first, then dimensions
        let attempts = 0;
        let currentWidth = width;
        let currentHeight = height;
        const maxAttempts = 20;

        while (metadataSize > MAX_METADATA_SIZE && attempts < maxAttempts) {
          attempts++;

          // First 10 attempts: aggressively reduce quality
          if (attempts <= 10 && quality > 0.05) {
            quality = Math.max(0.05, quality - 0.15);
            compressedDataUrl = canvas.toDataURL('image/webp', quality);
            base64Data = compressedDataUrl.split(',')[1];
            metadataSize = calculateActualMetadataSize(base64Data);
            if (metadataSize <= MAX_METADATA_SIZE) { break; }
          }

          // After quality is very low, start reducing dimensions
          const reductionFactor = 0.85; // Reduce by 15% each iteration
          currentWidth = Math.floor(currentWidth * reductionFactor);
          currentHeight = Math.floor(currentHeight * reductionFactor);

          if (currentWidth < 16 || currentHeight < 16) {
            // Too small - try one final attempt at minimum quality
            quality = 0.05;
            compressedDataUrl = canvas.toDataURL('image/webp', quality);
            base64Data = compressedDataUrl.split(',')[1];
            break;
          }

          // Clear and redraw at new size
          const tempCanvas = document.createElement('canvas');
          tempCanvas.width = currentWidth;
          tempCanvas.height = currentHeight;
          const tempCtx = tempCanvas.getContext('2d');
          if (tempCtx) {
            tempCtx.drawImage(img, 0, 0, currentWidth, currentHeight);
            compressedDataUrl = tempCanvas.toDataURL('image/webp', quality);
            base64Data = compressedDataUrl.split(',')[1];
            metadataSize = calculateActualMetadataSize(base64Data);
          }
        }

        resolve(base64Data);
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    };

    img.onerror = () => {
      reject(new Error('Failed to load image'));
    };

    // Load the image
    const reader = new FileReader();
    reader.onload = (e) => {
      img.src = e.target?.result as string;
    };
    reader.onerror = () => {
      reject(new Error('Failed to read image file'));
    };
    reader.readAsDataURL(file);
  }));
}

/**
 * Calculate optimal dimensions and quality for the image
 */

