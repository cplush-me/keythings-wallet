import type { KeetaCapability } from '~/lib/wallet-provider';

export type PendingOriginApprovalReason = 'connect' | 'capability';

export type PendingOriginApproval = {
  id: string;
  origin: string;
  pageUrl: string | null;
  createdAt: number;
  requestedCapabilities: KeetaCapability[];
  reason: PendingOriginApprovalReason;
};

export type ApprovalDecision = 'approve' | 'reject';
