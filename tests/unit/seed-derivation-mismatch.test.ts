import { describe, expect, it } from 'vitest';
import { mnemonicToEntropy, validateMnemonic } from '@scure/bip39';
import { wordlist as english } from '@scure/bip39/wordlists/english.js';
import KeetaNet from '@keetanetwork/keetanet-client';
import { accountFromSeed } from '~/lib/keeta-sdk-service';

const SAMPLE_MNEMONIC =
  'exclude eagle tool skull hammer ship flame leopard wrap common marine sunset fold cute amount number dragon much dial update zone crystal annual eternal';
const EXPECTED_ADDRESS =
  'keeta_aabkezxcn33inlqzx5saospsjemulu67lgi3yh7asy4wcvk75ag2djyigsfdrrq';

describe('Keeta seed derivation', () => {
  it('derives different seeds from mnemonic entropy vs seedFromPassphrase', async () => {
    expect(validateMnemonic(SAMPLE_MNEMONIC, english)).toBe(true);

    const { Account } = KeetaNet.lib;

    const entropy = mnemonicToEntropy(SAMPLE_MNEMONIC, english);
    const entropyHex = Buffer.from(entropy).toString('hex').toUpperCase();
    const entropyAccount = Account.fromSeed(entropyHex, 0);
    const entropyAddress = Account.toPublicKeyString(entropyAccount);

    const passphraseSeed = (await Account.seedFromPassphrase(SAMPLE_MNEMONIC, { asString: true })) as string;
    const passphraseAccount = Account.fromSeed(passphraseSeed, 0);
    const passphraseAddress = Account.toPublicKeyString(passphraseAccount);

    expect(passphraseSeed).not.toBe(entropyHex);
    expect(passphraseAddress).not.toEqual(entropyAddress);
  });

  it('derives the expected account using accountFromSeed', async () => {
    expect(validateMnemonic(SAMPLE_MNEMONIC, english)).toBe(true);

    const { Account } = KeetaNet.lib;

    const passphraseSeed = (await Account.seedFromPassphrase(SAMPLE_MNEMONIC, {
      asString: true,
    })) as string;
    const sdkAccount = Account.fromSeed(passphraseSeed, 0);
    const sdkAddress = Account.toPublicKeyString(sdkAccount);

    const walletAccount = await accountFromSeed(SAMPLE_MNEMONIC, 0);
    const walletAddress = Account.toPublicKeyString(walletAccount);

    expect(walletAddress).toEqual(EXPECTED_ADDRESS);
    expect(walletAddress).toEqual(sdkAddress);
  });
});
