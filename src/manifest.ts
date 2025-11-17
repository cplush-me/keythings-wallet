// import type { ManifestV3 } from '@crxjs/vite-plugin';

import { manifestJson, type ManifestJson } from './manifest-data';

const manifest: ManifestJson = {
  ...manifestJson,
};

export default manifest;
