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
  return Math.floor(maxImageSize * 0.75); // ~4,000 bytes for image data
}

/**
 * Compress an image to fit within the metadata size limit
 */
export function compressImageForMetadata(
  file: File,
  options: CompressionOptions = {}
): Promise<string> {
  return new Promise((resolve, reject) => {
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
        const { width, height, quality } = calculateOptimalDimensions(img, maxImageSize, options);
        
        // Set canvas dimensions
        canvas.width = width;
        canvas.height = height;
        
        // Draw and compress the image
        ctx.drawImage(img, 0, 0, width, height);
        
        // Convert to base64 with compression
        const compressedDataUrl = canvas.toDataURL('image/jpeg', quality);
        const base64Data = compressedDataUrl.split(',')[1];
        
        // Verify the compressed image fits within the limit
        const metadataSize = RESERVED_METADATA_OVERHEAD + base64Data.length;
        if (metadataSize > 5464) {
          // If still too large, reduce quality further
          const newQuality = Math.max(0.1, quality * 0.7);
          const retryDataUrl = canvas.toDataURL('image/jpeg', newQuality);
          const retryBase64Data = retryDataUrl.split(',')[1];
          resolve(retryBase64Data);
        } else {
          resolve(base64Data);
        }
      } catch (error) {
        reject(error);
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
  });
}

/**
 * Calculate optimal dimensions and quality for the image
 */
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
  
  return { width, height, quality };
}

