import { useCallback, useEffect, useState } from 'react';
import { RuntimeMessagingUnavailableError, sendRuntimeMessage } from '~/lib/runtime-messaging';
import type {
  PendingOriginApproval,
  ApprovalDecision,
  PendingOriginApprovalReason
} from '~/types/approvals';
import type { KeetaCapability } from '~/lib/wallet-provider';
import type { SerializedKeetaError } from '~/lib/wallet-provider';
import { secureLogger } from '~/lib/secure-logger';

const PENDING_APPROVALS_UPDATE_MESSAGE = 'keeta:pending-approvals-updated';

type PendingApprovalsResponse = {
  type: 'keeta:pending-approvals';
  approvals: PendingOriginApproval[];
};

type ApprovalProcessedResponse = {
  type: 'keeta:approval-processed';
  approvalId: string;
};

type ExtensionErrorResponse = {
  type: 'keeta:error';
  error: SerializedKeetaError;
};

type RuntimeMessageListener = (
  message: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void,
) => void;

const isObject = (value: unknown): value is { [key: string]: unknown } =>
  typeof value === 'object' && value !== null;

const isCapability = (value: unknown): value is KeetaCapability =>
  value === 'read' || value === 'sign' || value === 'transact' || value === 'network';

export const normaliseCapabilities = (value: unknown): KeetaCapability[] => {
  if (!Array.isArray(value)) {
    return(['read']);
  }

  const unique = new Set<KeetaCapability>();

  for (const entry of value) {
    if (isCapability(entry)) {
      unique.add(entry);
    }
  }

  return(unique.size > 0 ? Array.from(unique) : ['read']);
};

const parseReason = (value: unknown): PendingOriginApprovalReason =>
  value === 'capability' ? 'capability' : 'connect';

export const parsePendingApproval = (value: unknown): PendingOriginApproval | null => {
  if (!isObject(value)) {
    return(null);
  }

  const idValue = value.id;
  const originValue = value.origin;
  const createdAtValue = value.createdAt;
  const pageUrlValue = value.pageUrl;

  if (typeof idValue !== 'string' || typeof originValue !== 'string' || typeof createdAtValue !== 'number') {
    return(null);
  }

  const pageUrl = typeof pageUrlValue === 'string' ? pageUrlValue : null;
  const requestedCapabilities = normaliseCapabilities(value.requestedCapabilities);
  const reason = parseReason(value.reason);

  return({
    id: idValue,
    origin: originValue,
    pageUrl,
    createdAt: createdAtValue,
    requestedCapabilities,
    reason
  });
};

const isPendingApprovalsResponse = (value: unknown): value is PendingApprovalsResponse => {
  if (!isObject(value) || value.type !== 'keeta:pending-approvals') {
    return(false);
  }

  if (!Array.isArray(value.approvals)) {
    return(false);
  }

  return(value.approvals.every((entry) => parsePendingApproval(entry) !== null));
};

const isApprovalProcessedResponse = (value: unknown): value is ApprovalProcessedResponse =>
  isObject(value) && value.type === 'keeta:approval-processed' && typeof value.approvalId === 'string';

const isErrorResponse = (value: unknown): value is ExtensionErrorResponse =>
  isObject(value) && value.type === 'keeta:error' && isObject(value.error) && typeof value.error.message === 'string';

const isUpdateMessage = (value: unknown): boolean =>
  isObject(value) && value.type === PENDING_APPROVALS_UPDATE_MESSAGE;

export const normaliseApprovals = (approvals: unknown[]): PendingOriginApproval[] => {
  const deduped = new Map<string, PendingOriginApproval>();

  for (const entry of approvals) {
    const parsed = parsePendingApproval(entry);
    if (!parsed) {
      continue;
    }

    const existing = deduped.get(parsed.id);
    if (!existing || parsed.createdAt < existing.createdAt) {
      deduped.set(parsed.id, parsed);
    }
  }

  return(Array.from(deduped.values()).sort((a, b) => a.createdAt - b.createdAt));
};

export const usePendingApprovals = () => {
  const [approvals, setApprovals] = useState<PendingOriginApproval[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await sendRuntimeMessage<
        PendingApprovalsResponse | ExtensionErrorResponse | undefined
      >({ type: 'keeta:getPendingApprovals' });

      if (isErrorResponse(response)) {
        secureLogger.warn('Failed to fetch pending approvals:', response.error);
        setApprovals([]);
        return;
      }

      if (isPendingApprovalsResponse(response)) {
        setApprovals(normaliseApprovals(response.approvals));
        return;
      }

      setApprovals([]);
    } catch (error) {
      if (error instanceof RuntimeMessagingUnavailableError) {
        setApprovals([]);
        return;
      }
      secureLogger.warn('Unable to fetch pending approvals:', error);
      setApprovals([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const respond = useCallback(
    async (approvalId: string, decision: ApprovalDecision): Promise<void> => {
      if (!approvalId) {
        throw(new Error('Invalid approval identifier'));
      }

      try {
        const response = await sendRuntimeMessage<
          ApprovalProcessedResponse | ExtensionErrorResponse | undefined
        >({
          type: 'keeta:respondPendingApproval',
          approvalId,
          decision
        });

        if (isErrorResponse(response)) {
          throw(new Error(response.error.message));
        }

        if (response !== undefined && !isApprovalProcessedResponse(response)) {
          // Unexpected payload; refresh to recover gracefully.
          secureLogger.warn('Unexpected approval response payload:', response);
        }
      } catch (error) {
        if (error instanceof RuntimeMessagingUnavailableError) {
          throw(new Error('Wallet runtime is unavailable'));
        }
        if (error instanceof Error) {
          throw(error);
        }
        throw(new Error('Failed to update approval request'));
      } finally {
        void refresh();
      }
    },
    [refresh]
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage?.addListener) {
      return;
    }

    const listener: RuntimeMessageListener = (message) => {
      if (isUpdateMessage(message)) {
        void refresh();
      }
    };

    chrome.runtime.onMessage.addListener(listener);

    return(() => {
      chrome.runtime.onMessage.removeListener(listener);
    });
  }, [refresh]);

  return({ approvals, isLoading, refresh, respond });
};
