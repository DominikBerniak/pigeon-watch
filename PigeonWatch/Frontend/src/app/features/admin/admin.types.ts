export type { AdminMessage, AdminMessagePage } from '../../core/moderation/moderation-api';

export const adminUserPageSizes: readonly number[] = [10, 20, 30];

export const defaultAdminUserPageSize = 10;

export const banReasonMaxLength = 500;

export const adminMessageMaxLength = 1000;

export interface AdminUserListItem {
  id: string;
  displayName: string;
  isAdmin: boolean;
  isBanned: boolean;
  banEndsAt: string | null;
  warningCount: number;
}

export interface AdminUserPage {
  items: AdminUserListItem[];
  totalCount: number;
}

export interface UserBanState {
  isBanned: boolean;
  endsAt: string | null;
  reason: string | null;
  bannedAt: string | null;
}

export interface UserBanHistoryItem {
  id: string;
  bannedAt: string;
  endsAt: string | null;
  reason: string;
  liftedAt: string | null;
}

export interface AdminUser {
  id: string;
  displayName: string;
  createdAt: string;
  isAdmin: boolean;
  activeBan: UserBanState | null;
  bans: UserBanHistoryItem[];
  warningCount: number;
  unacknowledgedWarningCount: number;
}

export interface AdminThreadListItem {
  userId: string;
  displayName: string;
  lastMessageAt: string;
  hasUnread: boolean;
}

export interface AdminThreadPage {
  items: AdminThreadListItem[];
  totalCount: number;
}

export interface BanRequest {
  endsAt?: string;
  reason: string;
}
