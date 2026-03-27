import { apiClient } from "./api-client";
import type { WorkspaceQuota, WorkspaceSummary } from "./types";

export const workspaceApi = {
  list: () =>
    apiClient.get<{ workspaces: WorkspaceSummary[]; quota: WorkspaceQuota }>("/workspaces"),
  create: (input: { name: string; description?: string }) =>
    apiClient.post<{ workspace: WorkspaceSummary; quota: WorkspaceQuota }>("/workspaces", input)
};
