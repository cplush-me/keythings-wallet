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

        // Verify the compressed image fits within the limit
        let metadataSize = RESERVED_METADATA_OVERHEAD + base64Data.length;

        // If too large, reduce quality first, then dimensions
        let attempts = 0;
        while (metadataSize > 5464 && attempts < 5) {
          attempts++;

          // First try reducing quality
          if (quality > 0.1) {
            quality = Math.max(0.1, quality - 0.2);
            compressedDataUrl = canvas.toDataURL('image/webp', quality);
            base64Data = compressedDataUrl.split(',')[1];
            metadataSize = RESERVED_METADATA_OVERHEAD + base64Data.length;
            if (metadataSize <= 5464) { break; }
          }

          // If quality reduction isn't enough, reduce dimensions
          const newWidth = Math.floor(width * (1 - (attempts * 0.15)));
          const newHeight = Math.floor(height * (1 - (attempts * 0.15)));

          if (newWidth < 16 || newHeight < 16) { break; } // Don't go too small

          // Clear and redraw at new size
          const tempCanvas = document.createElement('canvas');
          tempCanvas.width = newWidth;
          tempCanvas.height = newHeight;
          const tempCtx = tempCanvas.getContext('2d');
          if (tempCtx) {
            tempCtx.drawImage(img, 0, 0, newWidth, newHeight);
            compressedDataUrl = tempCanvas.toDataURL('image/webp', quality);
            base64Data = compressedDataUrl.split(',')[1];
            metadataSize = RESERVED_METADATA_OVERHEAD + base64Data.length;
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

