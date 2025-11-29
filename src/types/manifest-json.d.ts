// / <reference types="chrome" />

declare module '*manifest.json' {
  const manifest: chrome.runtime.ManifestV3;
  export default manifest;
}
