export interface Subscription {
  plan: "FREE" | "PRO" | "TEAM";
  status: "INACTIVE" | "TRIALING" | "ACTIVE" | "PAST_DUE" | "CANCELED";
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  hasGithubAccess: boolean;
}

export type ThemePreference = "LIGHT" | "DARK";

export interface User {
  id: string;
  name: string;
  email: string;
  emailVerifiedAt?: string | null;
  githubUsername?: string | null;
  avatarUrl?: string | null;
  themePreference: ThemePreference;
  subscription: Subscription;
}

export interface WorkspaceQuota {
  plan: "FREE" | "PRO" | "TEAM";
  limit: number | null;
  used: number;
  remaining: number | null;
  isUnlimited: boolean;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  description: string | null;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
  _count?: {
    boards: number;
  };
}

export interface BoardPermissionSet {
  canManageBoardSettings: boolean;
  canManageMembers: boolean;
  canManageRoles: boolean;
  canManageLists: boolean;
  canManageCards: boolean;
  canManageLabels: boolean;
  canManageGithub: boolean;
  canDeleteBoard: boolean;
}

export interface BoardCustomRole {
  id: string;
  boardId: string;
  name: string;
  baseRole: "OWNER" | "ADMIN" | "MEMBER" | "VIEWER";
  canManageBoardSettings: boolean;
  canManageMembers: boolean;
  canManageRoles: boolean;
  canManageLists: boolean;
  canManageCards: boolean;
  canManageLabels: boolean;
  canManageGithub: boolean;
  canDeleteBoard: boolean;
  createdAt: string;
  updatedAt: string;
  _count?: {
    members: number;
  };
}

export interface BoardMember {
  boardId: string;
  userId: string;
  role: "OWNER" | "ADMIN" | "MEMBER" | "VIEWER";
  customRoleId?: string | null;
  customRole?: Pick<BoardCustomRole, "id" | "name" | "baseRole"> | null;
  user: User;
}

export interface Label {
  id: string;
  boardId: string;
  name: string;
  color: string;
}

export interface ChecklistItem {
  id: string;
  checklistId: string;
  title: string;
  completed: boolean;
  position: number;
}

export interface Checklist {
  id: string;
  cardId: string;
  title: string;
  position: number;
  items: ChecklistItem[];
}

export interface CardAssignee {
  userId: string;
  user: User;
}

export interface CardLabel {
  labelId: string;
  label: Label;
}

export interface CardNote {
  id: string;
  cardId: string;
  authorId: string;
  content: string;
  source?: "FLOWBOARD" | "GITHUB";
  githubCommentId?: string | null;
  githubCommentUrl?: string | null;
  createdAt: string;
  updatedAt: string;
  author: User;
}

export interface CardAttachment {
  id: string;
  cardId: string;
  boardId: string;
  createdById: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  isImage: boolean;
}

export interface BoardAttachmentQuota {
  plan: "FREE" | "PRO" | "TEAM";
  limitBytes: number;
  usedBytes: number;
  remainingBytes: number;
}

export interface Card {
  id: string;
  listId: string;
  title: string;
  description: string | null;
  githubIssueId?: string | null;
  githubIssueNumber?: number | null;
  githubIssueUrl?: string | null;
  dueDate: string | null;
  position: number;
  assignees: CardAssignee[];
  labels: CardLabel[];
  checklists: Checklist[];
  notes: CardNote[];
  attachments: CardAttachment[];
}

export interface BoardList {
  id: string;
  boardId: string;
  title: string;
  position: number;
  cards: Card[];
}

export interface Board {
  id: string;
  title: string;
  description: string | null;
  coverId?: string | null;
  coverImageUrl?: string | null;
  githubEnabled: boolean;
  githubRepository: string | null;
  workspaceId: string;
  workspace: WorkspaceSummary;
  ownerId: string;
  members: BoardMember[];
  customRoles: BoardCustomRole[];
  myPermissions?: BoardPermissionSet;
  attachmentQuota: BoardAttachmentQuota;
  labels: Label[];
  lists: BoardList[];
}

export interface Activity {
  id: string;
  type: string;
  message: string;
  createdAt: string;
  actor: User | null;
}

export interface Notification {
  id: string;
  message: string;
  createdAt: string;
  readAt: string | null;
  board: { id: string; title: string } | null;
}
