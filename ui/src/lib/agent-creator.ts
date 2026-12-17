import type { CompanyUserDirectoryEntry } from "../api/access";
import type { CompanyUserProfile } from "./company-members";

const LOCAL_BOARD_USER_ID = "local-board";

export interface AgentCreatorProfile {
  label: string;
  avatarUrl: string | null;
  isFormerMember?: boolean;
}

export function humanAgentCreatorUserId(createdByUserId: string | null | undefined): string | null {
  return createdByUserId && createdByUserId !== LOCAL_BOARD_USER_ID ? createdByUserId : null;
}

export function resolveAgentCreatorLabel(
  createdByUserId: string | null | undefined,
  users: CompanyUserDirectoryEntry[] | undefined,
): string | null {
  const creatorUserId = humanAgentCreatorUserId(createdByUserId);
  if (!creatorUserId || !users) return null;
  const humans = users.filter((entry) => entry.principalId !== LOCAL_BOARD_USER_ID);
  if (humans.length < 2) return null;
  const creator = humans.find((entry) => entry.principalId === creatorUserId);
  if (!creator) return "前成员";
  return creator.user?.name?.trim() || creator.user?.email || "未知用户";
}

/**
 * Resolve creator display name and avatar for an explicit "Created by" column.
 * Unlike `resolveAgentCreatorLabel` (which suppresses the always-on detail
 * subtitle in single-human/local workspaces), the roster column is user-toggled
 * and always attributes the creator when `createdByUserId` is present.
 */
export function resolveAgentCreatorProfile(
  createdByUserId: string | null | undefined,
  userProfiles: ReadonlyMap<string, CompanyUserProfile> | undefined,
  directoryLoaded: boolean,
): AgentCreatorProfile | null {
  if (!createdByUserId) return null;
  const profile = userProfiles?.get(createdByUserId);
  if (profile) {
    return { label: profile.label, avatarUrl: profile.image };
  }
  if (createdByUserId === LOCAL_BOARD_USER_ID) {
    return { label: "本地用户", avatarUrl: null };
  }
  if (!directoryLoaded) return null;
  return { label: "前成员", avatarUrl: null, isFormerMember: true };
}
