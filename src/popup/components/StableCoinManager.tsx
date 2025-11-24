/**
 * Stable Coin Manager Component
 * Provides UI for creating and managing Keeta-backed stable coins
 */

import React, { useState, useEffect, useCallback } from 'react';
import { useKeeta } from '../../lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import { Button, Input } from '~/components/ui';
import ActionButton from './ActionButton';
import { secureLogger } from '~/lib/secure-logger';
import { generateSecureUppercaseString } from '~/lib/secure-random';

type CollateralConfig = {
  minCollateralRatio: number;
  liquidationRatio: number;
  liquidationPenalty: number;
};

type StabilityConfig = {
  targetPrice: number;
  priceTolerance: number;
  rebalanceFrequency: number;
};

type StableCoinPosition = {
  stableCoinBalance: bigint;
  collateralBalance: bigint;
  collateralRatio: number;
  maxMintable: bigint;
};

type StableCoinReserveStats = {
  totalCollateral: bigint;
  totalStableCoins: bigint;
  collateralRatio: number;
  reserveHealth: 'healthy' | 'warning' | 'critical';
};

type CreateStableCoinParams = {
  name: string;
  symbol: string;
  referenceAsset: string;
  collateral: CollateralConfig;
  stability: StabilityConfig;
};

type DepositCollateralParams = {
  userAddress: string;
  collateralAmount: bigint;
  keetaTokenAddress: string;
};

type WithdrawCollateralParams = {
  userAddress: string;
  stableCoinAmount: bigint;
  keetaTokenAddress: string;
};

type DepositCollateralResult = {
  mintedAmount: bigint;
  position: StableCoinPosition;
};

type WithdrawCollateralResult = {
  withdrawnAmount: bigint;
  position: StableCoinPosition;
};

interface StableCoinService {
  createStableCoin(params: CreateStableCoinParams): Promise<string>;
  depositCollateral(params: DepositCollateralParams): Promise<DepositCollateralResult>;
  withdrawCollateral(params: WithdrawCollateralParams): Promise<WithdrawCollateralResult>;
  getUserPosition(userAddress: string): Promise<StableCoinPosition>;
  getReserveStats(): Promise<StableCoinReserveStats>;
}

class DemoStableCoinService implements StableCoinService {
  private readonly ownerAddress: string;

  private collateralConfig: CollateralConfig | null = null;

  private stabilityConfig: StabilityConfig | null = null;

  private position: StableCoinPosition = {
    stableCoinBalance: 0n,
    collateralBalance: 0n,
    collateralRatio: 1,
    maxMintable: 0n,
  };

  private stats: StableCoinReserveStats = {
    totalCollateral: 0n,
    totalStableCoins: 0n,
    collateralRatio: 1,
    reserveHealth: 'healthy',
  };

  constructor(
    _client: unknown,
    _reserveAddress: string,
    ownerAddress: string,
  ) {
    this.ownerAddress = ownerAddress;
  }

  async createStableCoin(params: CreateStableCoinParams): Promise<string> {
    this.collateralConfig = params.collateral;
    this.stabilityConfig = params.stability;
    this.position = {
      stableCoinBalance: 0n,
      collateralBalance: 0n,
      collateralRatio: params.collateral.minCollateralRatio,
      maxMintable: 0n,
    };
    this.stats = {
      totalCollateral: 0n,
      totalStableCoins: 0n,
      collateralRatio: params.collateral.minCollateralRatio,
      reserveHealth: 'healthy',
    };

    const identifier = generateSecureUppercaseString(8);
    return `demo-${identifier}`;
  }

  async depositCollateral(params: DepositCollateralParams): Promise<DepositCollateralResult> {
    this.ensureConfigured();
    this.ensureUser(params.userAddress);

    const mintedAmount = this.estimateMintedAmount(params.collateralAmount);
    this.position = {
      ...this.position,
      stableCoinBalance: this.position.stableCoinBalance + mintedAmount,
      collateralBalance: this.position.collateralBalance + params.collateralAmount,
    };
    this.updateMetrics();

    return {
      mintedAmount,
      position: { ...this.position },
    };
  }

  async withdrawCollateral(params: WithdrawCollateralParams): Promise<WithdrawCollateralResult> {
    this.ensureConfigured();
    this.ensureUser(params.userAddress);

    const safeStableAmount = params.stableCoinAmount <= this.position.stableCoinBalance
      ? params.stableCoinAmount
      : this.position.stableCoinBalance;
    const collateralValue = this.estimateCollateralForStableCoins(safeStableAmount);
    const remainingCollateral = this.position.collateralBalance > collateralValue
      ? this.position.collateralBalance - collateralValue
      : 0n;

    this.position = {
      ...this.position,
      stableCoinBalance: this.position.stableCoinBalance - safeStableAmount,
      collateralBalance: remainingCollateral,
    };
    this.updateMetrics();

    return {
      withdrawnAmount: collateralValue,
      position: { ...this.position },
    };
  }

  async getUserPosition(userAddress: string): Promise<StableCoinPosition> {
    this.ensureUser(userAddress);
    return { ...this.position };
  }

  async getReserveStats(): Promise<StableCoinReserveStats> {
    return { ...this.stats };
  }

  private ensureConfigured(): void {
    if (!this.collateralConfig || !this.stabilityConfig) {
      throw new Error('Stable coin has not been configured yet');
    }
  }

  private ensureUser(userAddress: string): void {
    if (userAddress !== this.ownerAddress) {
      throw new Error('Only the creator of this demo stable coin can manage it');
    }
  }

  private estimateMintedAmount(collateralAmount: bigint): bigint {
    const minRatio = Math.max(this.collateralConfig?.minCollateralRatio ?? 1.5, 1);
    const asNumber = Number(collateralAmount);
    if (!Number.isFinite(asNumber) || asNumber <= 0) {
      return 0n;
    }
    const minted = BigInt(Math.floor(asNumber / minRatio));
    return minted > 0n ? minted : 1n;
  }

  private estimateCollateralForStableCoins(stableCoinAmount: bigint): bigint {
    const minRatio = Math.max(this.collateralConfig?.minCollateralRatio ?? 1.5, 1);
    const asNumber = Number(stableCoinAmount);
    if (!Number.isFinite(asNumber) || asNumber <= 0) {
      return 0n;
    }
    const estimated = BigInt(Math.floor(asNumber * minRatio));
    return estimated <= this.position.collateralBalance ? estimated : this.position.collateralBalance;
  }

  private updateMetrics(): void {
    const minRatio = Math.max(this.collateralConfig?.minCollateralRatio ?? 1, 1);
    const stableAsNumber = Number(this.position.stableCoinBalance);
    const collateralAsNumber = Number(this.position.collateralBalance);
    const calculatedRatio = stableAsNumber > 0
      ? collateralAsNumber / stableAsNumber
      : minRatio;
    const safeRatio = Number.isFinite(calculatedRatio) && calculatedRatio > 0 ? calculatedRatio : minRatio;
    const maxMintable = BigInt(Math.max(Math.floor(collateralAsNumber / minRatio), 0));

    this.position = {
      ...this.position,
      collateralRatio: safeRatio,
      maxMintable,
    };

    this.stats = {
      totalCollateral: this.position.collateralBalance,
      totalStableCoins: this.position.stableCoinBalance,
      collateralRatio: safeRatio,
      reserveHealth: this.getReserveHealth(safeRatio),
    };
  }

  private getReserveHealth(ratio: number): StableCoinReserveStats['reserveHealth'] {
    const warningThreshold = this.collateralConfig?.minCollateralRatio ?? 1.5;
    const criticalThreshold = this.collateralConfig?.liquidationRatio ?? 1.1;
    if (ratio < criticalThreshold) {
      return 'critical';
    }
    if (ratio < warningThreshold) {
      return 'warning';
    }
    return 'healthy';
  }
}

interface StableCoinManagerProps {
  onClose?: () => void;
}

export const StableCoinManager: React.FC<StableCoinManagerProps> = ({ onClose }) => {
  const { client, account } = useKeeta(
    state => ({ client: state.client, account: state.account }),
    shallow,
  );
  const [activeTab, setActiveTab] = useState<'create' | 'manage' | 'positions'>('create');
  const [isLoading, setIsLoading] = useState(false);
  const [stableCoinService, setStableCoinService] = useState<StableCoinService | null>(null);
  const [userPosition, setUserPosition] = useState<StableCoinPosition | null>(null);
  const [reserveStats, setReserveStats] = useState<StableCoinReserveStats | null>(null);

  // Form states for creating stable coin
  const [formData, setFormData] = useState({
    name: 'KeetaUSD',
    symbol: 'KUSD',
    referenceAsset: 'USD',
    minCollateralRatio: 1.5,
    liquidationRatio: 1.1,
    liquidationPenalty: 0.05,
    targetPrice: 1.0,
    priceTolerance: 0.05,
    rebalanceFrequency: 100,
  });

  const handleCreateStableCoin = async () => {
    if (!client || !account) return;

    setIsLoading(true);
    try {
      const collateral: CollateralConfig = {
        minCollateralRatio: formData.minCollateralRatio,
        liquidationRatio: formData.liquidationRatio,
        liquidationPenalty: formData.liquidationPenalty,
      };

      const stability: StabilityConfig = {
        targetPrice: formData.targetPrice,
        priceTolerance: formData.priceTolerance,
        rebalanceFrequency: formData.rebalanceFrequency,
      };

      // For demo purposes, using a placeholder reserve address
      // In production, this would be a proper reserve account
      const reserveAddress = account.publicKeyString.toString();

      const service = new DemoStableCoinService(client, reserveAddress, account.publicKeyString.toString());
      const stableCoinAddress = await service.createStableCoin({
        name: formData.name,
        symbol: formData.symbol,
        referenceAsset: formData.referenceAsset,
        collateral,
        stability,
      });

      setStableCoinService(service);
      const [position, stats] = await Promise.all([
        service.getUserPosition(account.publicKeyString.toString()),
        service.getReserveStats(),
      ]);
      setUserPosition(position);
      setReserveStats(stats);
      setActiveTab('manage');
      alert(`Stable coin created successfully! Address: ${stableCoinAddress}`);
    } catch (error) {
      secureLogger.error('Error creating stable coin:', error);
      alert('Failed to create stable coin. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDepositCollateral = async (collateralAmount: bigint, keetaTokenAddress: string) => {
    if (!stableCoinService || !account) return;

    setIsLoading(true);
    try {
      const result = await stableCoinService.depositCollateral({
        userAddress: account.publicKeyString.toString(),
        collateralAmount,
        keetaTokenAddress,
      });

      setUserPosition(result.position);
      setReserveStats(await stableCoinService.getReserveStats());
      alert(`Successfully minted ${result.mintedAmount} stable coins!`);
    } catch (error) {
      secureLogger.error('Error depositing collateral:', error);
      alert('Failed to deposit collateral. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleWithdrawCollateral = async (stableCoinAmount: bigint, keetaTokenAddress: string) => {
    if (!stableCoinService || !account) return;

    setIsLoading(true);
    try {
      const result = await stableCoinService.withdrawCollateral({
        userAddress: account.publicKeyString.toString(),
        stableCoinAmount,
        keetaTokenAddress,
      });

      setUserPosition(result.position);
      setReserveStats(await stableCoinService.getReserveStats());
      alert(`Successfully withdrew ${result.withdrawnAmount} collateral!`);
    } catch (error) {
      secureLogger.error('Error withdrawing collateral:', error);
      alert('Failed to withdraw collateral. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const loadUserPosition = useCallback(async () => {
    if (!stableCoinService || !account) return;

    try {
      const position = await stableCoinService.getUserPosition(account.publicKeyString.toString());
      setUserPosition(position);

      const stats = await stableCoinService.getReserveStats();
      setReserveStats(stats);
    } catch (error) {
      secureLogger.error('Error loading position:', error);
    }
  }, [stableCoinService, account]);

  useEffect(() => {
    if (stableCoinService && account) {
      loadUserPosition();
    }
  }, [stableCoinService, account, loadUserPosition]);

  const renderCreateTab = () => (
    <div className="space-y-6">
      <div className="bg-white rounded-lg p-6 shadow-sm">
        <h3 className="text-lg font-semibold mb-4">Stable Coin Configuration</h3>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Name
            </label>
            <Input
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="e.g., KeetaUSD"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Symbol
            </label>
            <Input
              type="text"
              value={formData.symbol}
              onChange={(e) => setFormData({ ...formData, symbol: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="e.g., KUSD"
            />
          </div>
        </div>

        <div className="mt-4">
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Reference Asset
          </label>
          <Input
            type="text"
            value={formData.referenceAsset}
            onChange={(e) => setFormData({ ...formData, referenceAsset: e.target.value })}
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="e.g., USD"
          />
        </div>
      </div>

      <div className="bg-white rounded-lg p-6 shadow-sm">
        <h3 className="text-lg font-semibold mb-4">Collateral Configuration</h3>

        <div className="grid grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Min Collateral Ratio
            </label>
            <Input
              type="number"
              step="0.01"
              value={formData.minCollateralRatio}
              onChange={(e) => setFormData({ ...formData, minCollateralRatio: parseFloat(e.target.value) })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="1.5"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Liquidation Ratio
            </label>
            <Input
              type="number"
              step="0.01"
              value={formData.liquidationRatio}
              onChange={(e) => setFormData({ ...formData, liquidationRatio: parseFloat(e.target.value) })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="1.1"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Liquidation Penalty
            </label>
            <Input
              type="number"
              step="0.01"
              value={formData.liquidationPenalty}
              onChange={(e) => setFormData({ ...formData, liquidationPenalty: parseFloat(e.target.value) })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="0.05"
            />
          </div>
        </div>
      </div>

      <div className="bg-white rounded-lg p-6 shadow-sm">
        <h3 className="text-lg font-semibold mb-4">Stability Configuration</h3>

        <div className="grid grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Target Price
            </label>
            <Input
              type="number"
              step="0.01"
              value={formData.targetPrice}
              onChange={(e) => setFormData({ ...formData, targetPrice: parseFloat(e.target.value) })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="1.0"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Price Tolerance
            </label>
            <Input
              type="number"
              step="0.01"
              value={formData.priceTolerance}
              onChange={(e) => setFormData({ ...formData, priceTolerance: parseFloat(e.target.value) })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="0.05"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Rebalance Frequency
            </label>
            <Input
              type="number"
              value={formData.rebalanceFrequency}
              onChange={(e) => setFormData({ ...formData, rebalanceFrequency: parseInt(e.target.value) })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="100"
            />
          </div>
        </div>
      </div>

      <ActionButton
        label={isLoading ? 'Creating Stable Coin...' : 'Create Stable Coin'}
        onClick={handleCreateStableCoin}
        disabled={isLoading || !client || !account}
        className="w-full"
      />
    </div>
  );

  const renderManageTab = () => (
    <div className="space-y-6">
      {userPosition && (
        <div className="bg-white rounded-lg p-6 shadow-sm">
          <h3 className="text-lg font-semibold mb-4">Your Position</h3>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-sm text-gray-600">Stable Coin Balance</div>
              <div className="text-xl font-semibold">{userPosition.stableCoinBalance.toString()}</div>
            </div>

            <div>
              <div className="text-sm text-gray-600">Collateral Balance</div>
              <div className="text-xl font-semibold">{userPosition.collateralBalance.toString()}</div>
            </div>

            <div>
              <div className="text-sm text-gray-600">Collateral Ratio</div>
              <div className={`text-xl font-semibold ${userPosition.collateralRatio < 1.5 ? 'text-red-600' : 'text-green-600'}`}>
                {(userPosition.collateralRatio * 100).toFixed(2)}%
              </div>
            </div>

            <div>
              <div className="text-sm text-gray-600">Max Mintable</div>
              <div className="text-xl font-semibold">{userPosition.maxMintable.toString()}</div>
            </div>
          </div>

          {userPosition.collateralRatio < 1.1 && (
            <div className="mt-4 p-3 bg-red-100 border border-red-300 rounded-md">
              <div className="text-red-700 text-sm">
                ⚠️ Position is undercollateralized and may be liquidated
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4">
        <div className="bg-white rounded-lg p-6 shadow-sm">
          <h3 className="text-lg font-semibold mb-4">Deposit Collateral</h3>
          <div className="space-y-3">
            <Input
              type="number"
              placeholder="Collateral Amount"
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <Input
              type="text"
              placeholder="Keeta Token Address"
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <ActionButton
              label="Deposit & Mint"
              onClick={() => handleDepositCollateral(1000n, 'keeta-token-address')}
              disabled={isLoading}
              className="w-full"
            />
          </div>
        </div>

        <div className="bg-white rounded-lg p-6 shadow-sm">
          <h3 className="text-lg font-semibold mb-4">Withdraw Collateral</h3>
          <div className="space-y-3">
            <Input
              type="number"
              placeholder="Stable Coin Amount"
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <Input
              type="text"
              placeholder="Keeta Token Address"
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <ActionButton
              label="Withdraw & Burn"
              onClick={() => handleWithdrawCollateral(500n, 'keeta-token-address')}
              disabled={isLoading}
              className="w-full"
            />
          </div>
        </div>
      </div>
    </div>
  );

  const renderPositionsTab = () => (
    <div className="space-y-6">
      {reserveStats && (
        <div className="bg-white rounded-lg p-6 shadow-sm">
          <h3 className="text-lg font-semibold mb-4">Reserve Statistics</h3>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-sm text-gray-600">Total Collateral</div>
              <div className="text-xl font-semibold">{reserveStats.totalCollateral.toString()}</div>
            </div>

            <div>
              <div className="text-sm text-gray-600">Total Stable Coins</div>
              <div className="text-xl font-semibold">{reserveStats.totalStableCoins.toString()}</div>
            </div>

            <div>
              <div className="text-sm text-gray-600">System Collateral Ratio</div>
              <div className={`text-xl font-semibold ${reserveStats.collateralRatio < 1.5 ? 'text-red-600' : 'text-green-600'}`}>
                {(reserveStats.collateralRatio * 100).toFixed(2)}%
              </div>
            </div>

            <div>
              <div className="text-sm text-gray-600">Reserve Health</div>
              <div className={`text-xl font-semibold ${
                reserveStats.reserveHealth === 'healthy' ? 'text-green-600' :
                reserveStats.reserveHealth === 'warning' ? 'text-yellow-600' : 'text-red-600'
              }`}>
                {reserveStats.reserveHealth.toUpperCase()}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-lg p-6 shadow-sm">
        <h3 className="text-lg font-semibold mb-4">Recent Activity</h3>
        <div className="text-gray-500 text-center py-8">
          No recent activity to display
        </div>
      </div>
    </div>
  );

  if (!client || !account) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-gray-500">Please connect your wallet to use stable coins</div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto p-6">
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-2xl font-bold">Stable Coin Manager</h2>
        {onClose && (
          <Button
            onClick={onClose}
            className="text-gray-500 hover:text-gray-700"
            variant="ghost"
            size="compact"
          >
            ✕
          </Button>
        )}
      </div>

      <div className="flex space-x-1 mb-6 bg-gray-100 rounded-lg p-1">
        <Button
          onClick={() => setActiveTab('create')}
          className={`flex-1 py-2 px-4 rounded-md text-sm font-medium ${
            activeTab === 'create'
              ? 'bg-white text-blue-600 shadow-sm'
              : 'text-gray-600 hover:text-gray-900'
          }`}
          variant="surface"
          size="compact"
        >
          Create
        </Button>
        <Button
          onClick={() => setActiveTab('manage')}
          className={`flex-1 py-2 px-4 rounded-md text-sm font-medium ${
            activeTab === 'manage'
              ? 'bg-white text-blue-600 shadow-sm'
              : 'text-gray-600 hover:text-gray-900'
          }`}
          variant="surface"
          size="compact"
        >
          Manage
        </Button>
        <Button
          onClick={() => setActiveTab('positions')}
          className={`flex-1 py-2 px-4 rounded-md text-sm font-medium ${
            activeTab === 'positions'
              ? 'bg-white text-blue-600 shadow-sm'
              : 'text-gray-600 hover:text-gray-900'
          }`}
          variant="surface"
          size="compact"
        >
          Positions
        </Button>
      </div>

      {activeTab === 'create' && renderCreateTab()}
      {activeTab === 'manage' && renderManageTab()}
      {activeTab === 'positions' && renderPositionsTab()}
    </div>
  );
};
