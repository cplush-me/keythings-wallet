export {
  secureStoreGet,
  secureStoreSet,
  secureStoreRemove,
  encryptSeed,
  decryptSeed,
  migrateStoredSecret,
} from './secure-store';

export type { DecryptedSecret, NormalisedStoredSecret, StoredSecret } from './secure-store';
