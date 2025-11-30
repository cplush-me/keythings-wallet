/**
 * Type declarations for imagetracerjs
 * @see https://github.com/nickvdyck/imagetracerjs
 */
declare module 'imagetracerjs' {
  interface ImageTracerOptions {
    // Color quantization
    colorsampling?: 0 | 1 | 2;
    numberofcolors?: number;
    mincolorratio?: number;
    colorquantcycles?: number;
    // Tracing
    blurradius?: number;
    blurdelta?: number;
    pathomit?: number;
    rightangleenhance?: boolean;
    // SVG output
    scale?: number;
    roundcoords?: number;
    desc?: boolean;
    viewbox?: boolean;
    lcpr?: number;
    qcpr?: number;
    // Line threshold
    ltres?: number;
    qtres?: number;
  }

  interface ImageTracer {
    imagedataToSVG(
      imageData: ImageData,
      options?: ImageTracerOptions | string
    ): string;

    imageToSVG(
      url: string,
      callback: (svgString: string) => void,
      options?: ImageTracerOptions | string
    ): void;
  }

  const imageTracer: ImageTracer;
  export = imageTracer;
}
