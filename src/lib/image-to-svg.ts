/**
 * Smart Image to SVG Conversion Utility
 *
 * Automatically converts raster images (PNG, JPG, WebP) to the optimal format:
 * - Simple images (logos, icons) → SVG (vector, infinitely scalable, tiny size)
 * - Complex images (photos, gradients) → WebP (compressed raster)
 *
 * This maximizes efficiency within the 5464 char metadata limit.
 */

import ImageTracer from 'imagetracerjs';

/**
 * Result of smart image conversion
 */
export interface ImageConversionResult {
  /** The format chosen after optimization */
  format: 'svg' | 'webp';
  /** The converted data (SVG string or base64 WebP) */
  data: string;
  /** Size in characters */
  size: number;
  /** Original image dimensions */
  originalDimensions: { width: number; height: number };
  /** Whether vectorization was attempted */
  vectorizationAttempted: boolean;
  /** Reason for format choice */
  reason: string;
}

/**
 * Options for smart conversion
 */
export interface SmartConversionOptions {
  /** Maximum output size in characters (default: 5000) */
  maxSize?: number;
  /** Maximum dimension for processing (default: 64) */
  maxDimension?: number;
  /** Maximum colors for SVG tracing (default: 8) */
  maxColors?: number;
  /** WebP quality fallback (default: 0.75) */
  webpQuality?: number;
  /** Force SVG output even if larger (default: false) */
  forceSvg?: boolean;
  /** Force WebP output, skip vectorization (default: false) */
  forceWebp?: boolean;
}

const DEFAULT_OPTIONS: Required<SmartConversionOptions> = {
  maxSize: 5000,
  maxDimension: 64,
  maxColors: 8,
  webpQuality: 0.75,
  forceSvg: false,
  forceWebp: false
};

/**
 * ImageTracer options type (matches imagetracerjs.d.ts)
 */
interface ImageTracerOptions {
  colorsampling?: 0 | 1 | 2;
  numberofcolors?: number;
  mincolorratio?: number;
  colorquantcycles?: number;
  blurradius?: number;
  blurdelta?: number;
  pathomit?: number;
  rightangleenhance?: boolean;
  scale?: number;
  roundcoords?: number;
  desc?: boolean;
  viewbox?: boolean;
  lcpr?: number;
  qcpr?: number;
  ltres?: number;
  qtres?: number;
}

/**
 * ImageTracer options optimized for token icons
 */
const TRACER_OPTIONS: ImageTracerOptions = {
  // Color sampling: 2 = deterministic, good for logos
  colorsampling: 2,
  // Limit colors for simpler output
  numberofcolors: 8,
  // Ignore tiny color areas (noise reduction)
  mincolorratio: 0.02,
  // Color quantization iterations
  colorquantcycles: 3,
  // No blur (keep sharp edges)
  blurradius: 0,
  blurdelta: 20,
  // Skip tiny paths (reduces noise)
  pathomit: 8,
  // Enhance right angles (better for geometric logos)
  rightangleenhance: true,
  // Output settings
  scale: 1,
  // Round coordinates to reduce size
  roundcoords: 1,
  // No description metadata
  desc: false,
  // Use viewBox for scalability
  viewbox: true,
  // Line and curve thresholds
  ltres: 1,
  qtres: 1
};

/**
 * Load an image from a data URL and get its ImageData
 */
function loadImageData(
  dataUrl: string,
  maxDimension: number
): Promise<{ imageData: ImageData; width: number; height: number }> {
  return(new Promise((resolve, reject) => {
    const img = new Image();

    img.onload = () => {
      // Scale down for processing
      const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
      const width = Math.round(img.width * scale);
      const height = Math.round(img.height * scale);

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Failed to get canvas context'));
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      const imageData = ctx.getImageData(0, 0, width, height);

      resolve({
        imageData,
        width: img.width,
        height: img.height
      });
    };

    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = dataUrl;
  }));
}

/**
 * Vectorize image data to SVG string
 */
function vectorizeToSvg(imageData: ImageData, maxColors: number): string {
  const options = {
    ...TRACER_OPTIONS,
    numberofcolors: maxColors
  };

  return(ImageTracer.imagedataToSVG(imageData, options));
}

/**
 * Single compression attempt
 */
function compressOnce(
  dataUrl: string,
  maxDimension: number,
  quality: number
): Promise<{ base64: string; size: number }> {
  return(new Promise((resolve, reject) => {
    const img = new Image();

    img.onload = () => {
      const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
      const width = Math.round(img.width * scale);
      const height = Math.round(img.height * scale);

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Failed to get canvas context'));
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);

      // Try WebP first, fallback to JPEG
      let resultDataUrl: string;
      try {
        resultDataUrl = canvas.toDataURL('image/webp', quality);
        if (!resultDataUrl.startsWith('data:image/webp')) {
          throw(new Error('WebP not supported'));
        }
      } catch {
        resultDataUrl = canvas.toDataURL('image/jpeg', quality);
      }

      // Extract base64 part
      const base64 = resultDataUrl.split(',')[1] || '';

      resolve({
        base64,
        size: base64.length
      });
    };

    img.onerror = () => reject(new Error('Failed to load image for compression'));
    img.src = dataUrl;
  }));
}

/**
 * Compress image to WebP with progressive quality reduction
 */
async function compressToWebP(
  dataUrl: string,
  maxSize: number,
  maxDimension: number,
  initialQuality: number
): Promise<{ base64: string; size: number }> {
  const compressionSteps = [
    { dimension: maxDimension, quality: initialQuality },
    { dimension: maxDimension, quality: initialQuality - 0.1 },
    { dimension: Math.round(maxDimension * 0.75), quality: initialQuality },
    { dimension: Math.round(maxDimension * 0.75), quality: initialQuality - 0.15 },
    { dimension: Math.round(maxDimension * 0.5), quality: initialQuality - 0.1 }
  ];

  for (const { dimension, quality } of compressionSteps) {
    const result = await compressOnce(dataUrl, dimension, quality);
    if (result.size <= maxSize) {
      return(result);
    }
  }

  // Last resort: smallest possible
  return(await compressOnce(dataUrl, 32, 0.5));
}

/**
 * Optimize SVG string by removing unnecessary whitespace and attributes
 */
function optimizeSvg(svg: string): string {
  return(svg
    // Remove newlines and extra spaces
    .replace(/\n/g, '')
    .replace(/\s+/g, ' ')
    .replace(/>\s+</g, '><')
    // Remove unnecessary attributes
    .replace(/\s*xmlns:xlink="[^"]*"/g, '')
    // Trim
    .trim());
}

/**
 * Analyze image complexity to decide conversion strategy
 * Returns true if image appears simple enough for vectorization
 */
function analyzeImageComplexity(imageData: ImageData): {
  isSimple: boolean;
  uniqueColors: number;
  reason: string;
} {
  const { data, width, height } = imageData;
  const colorSet = new Set<string>();
  const pixelCount = width * height;

  // Sample pixels to count unique colors
  for (let i = 0; i < data.length; i += 4) {
    // Quantize colors to reduce noise (group similar colors)
    const r = Math.round(data[i] / 16) * 16;
    const g = Math.round(data[i + 1] / 16) * 16;
    const b = Math.round(data[i + 2] / 16) * 16;
    const a = data[i + 3] > 128 ? 255 : 0; // Binary alpha

    colorSet.add(`${r},${g},${b},${a}`);

    // Early exit if too many colors
    if (colorSet.size > 64) {
      return({
        isSimple: false,
        uniqueColors: colorSet.size,
        reason: 'Too many unique colors (>64) - likely a photo or gradient'
      });
    }
  }

  const uniqueColors = colorSet.size;

  // Simple images typically have:
  // - Few unique colors (< 32)
  // - Clear color boundaries
  if (uniqueColors <= 16) {
    return({
      isSimple: true,
      uniqueColors,
      reason: `Simple image with ${uniqueColors} colors - ideal for vectorization`
    });
  }

  if (uniqueColors <= 32 && pixelCount <= 64 * 64) {
    return({
      isSimple: true,
      uniqueColors,
      reason: `Moderate complexity (${uniqueColors} colors) - vectorization may work`
    });
  }

  return({
    isSimple: false,
    uniqueColors,
    reason: `Complex image with ${uniqueColors} colors - WebP compression recommended`
  });
}

/**
 * Smart image conversion - automatically chooses optimal format
 *
 * @param imageDataUrl - Source image as data URL (data:image/png;base64,...)
 * @param options - Conversion options
 * @returns Conversion result with optimal format
 *
 * @example
 * ```typescript
 * const result = await convertImageSmart(uploadedImageDataUrl);
 * if (result.format === 'svg') {
 *   metadata.iconSvg = result.data;
 * } else {
 *   metadata.icon = result.data;
 *   metadata.iconType = 'image/webp';
 * }
 * ```
 */
export async function convertImageSmart(
  imageDataUrl: string,
  options: SmartConversionOptions = {}
): Promise<ImageConversionResult> {
  const opts = { ...DEFAULT_OPTIONS, ...options };

  // Load and scale image
  const { imageData, width, height } = await loadImageData(
    imageDataUrl,
    opts.maxDimension
  );

  // Force WebP - skip vectorization entirely
  if (opts.forceWebp) {
    const webp = await compressToWebP(
      imageDataUrl,
      opts.maxSize,
      opts.maxDimension,
      opts.webpQuality
    );

    return({
      format: 'webp',
      data: webp.base64,
      size: webp.size,
      originalDimensions: { width, height },
      vectorizationAttempted: false,
      reason: 'WebP forced by options'
    });
  }

  // Analyze image complexity
  const complexity = analyzeImageComplexity(imageData);

  // Try vectorization if image appears simple
  if (complexity.isSimple || opts.forceSvg) {
    const rawSvg = vectorizeToSvg(imageData, opts.maxColors);
    const optimizedSvg = optimizeSvg(rawSvg);

    // Check if SVG fits within size limit
    if (optimizedSvg.length <= opts.maxSize || opts.forceSvg) {
      return({
        format: 'svg',
        data: optimizedSvg,
        size: optimizedSvg.length,
        originalDimensions: { width, height },
        vectorizationAttempted: true,
        reason: complexity.reason
      });
    }

    // SVG too large, fall back to WebP
    const webp = await compressToWebP(
      imageDataUrl,
      opts.maxSize,
      opts.maxDimension,
      opts.webpQuality
    );

    return({
      format: 'webp',
      data: webp.base64,
      size: webp.size,
      originalDimensions: { width, height },
      vectorizationAttempted: true,
      reason: `SVG was ${optimizedSvg.length} chars (>${opts.maxSize}) - using WebP instead`
    });
  }

  // Complex image - use WebP directly
  const webp = await compressToWebP(
    imageDataUrl,
    opts.maxSize,
    opts.maxDimension,
    opts.webpQuality
  );

  return({
    format: 'webp',
    data: webp.base64,
    size: webp.size,
    originalDimensions: { width, height },
    vectorizationAttempted: false,
    reason: complexity.reason
  });
}

/**
 * Get display-ready URL from conversion result
 */
export function getIconUrlFromResult(result: ImageConversionResult): string {
  if (result.format === 'svg') {
    return(`data:image/svg+xml,${encodeURIComponent(result.data)}`);
  }
  return(`data:image/webp;base64,${result.data}`);
}

/**
 * Resolve token icon from V2 metadata to displayable URL
 */
export function resolveTokenIconUrl(metadata: {
  iconSvg?: string;
  icon?: string;
  iconType?: string;
}): string | null {
  // Prefer SVG (vector, scalable)
  if (metadata.iconSvg) {
    return(`data:image/svg+xml,${encodeURIComponent(metadata.iconSvg)}`);
  }

  // Fallback to raster
  if (metadata.icon) {
    const mimeType = metadata.iconType ?? 'image/webp';
    return(`data:${mimeType};base64,${metadata.icon}`);
  }

  return(null);
}
