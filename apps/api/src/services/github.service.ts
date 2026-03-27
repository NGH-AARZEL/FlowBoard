import { randomUUID } from "node:crypto";
import type { BoardRole } from "@prisma/client";
import { z } from "zod";
import { env } from "../config/env.js";
import { ApiError } from "../lib/api-error.js";
import { prisma } from "../prisma.js";
import { hashPassword } from "../utils/password.js";

const githubUserSchema = z.object({
  id: z.number(),
  login: z.string(),
  name: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  avatar_url: z.string().url().nullable().optional()
});

const githubEmailSchema = z.array(
  z.object({
    email: z.string().email(),
    primary: z.boolean(),
    verified: z.boolean()
  })
);

const githubTokenSchema = z.object({
  access_token: z.string(),
  token_type: z.string(),
  scope: z.string().optional(),
  error: z.string().optional(),
  error_description: z.string().optional()
});

const githubIssueSchema = z.object({
  id: z.number(),
  number: z.number(),
  title: z.string(),
  body: z.string().nullable().optional(),
  html_url: z.string().url(),
  state: z.enum(["open", "closed"]),
  pull_request: z.unknown().optional(),
  labels: z
    .array(
      z.object({
        name: z.string(),
        color: z.string()
      })
    )
    .default([]),
  assignees: z
    .array(
      z.object({
        id: z.number(),
        login: z.string()
      })
    )
    .default([])
});

const githubIssueCommentUserSchema = z.object({
  id: z.number(),
  login: z.string(),
  avatar_url: z.string().url().nullable().optional()
});

const githubIssueCommentSchema = z.object({
  id: z.number(),
  body: z.string(),
  html_url: z.string().url(),
  created_at: z.string(),
  updated_at: z.string(),
  user: githubIssueCommentUserSchema
});

const githubIssueCommentMutationSchema = z.object({
  id: z.number(),
  html_url: z.string().url(),
  body: z.string()
});

interface GitHubProfile {
  githubId: string;
  login: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  accessToken: string;
}

const getGithubConfig = () => {
  const clientId = env.githubClientId;
  const clientSecret = env.githubClientSecret;
  const callbackUrl = env.githubCallbackUrl;

  if (!clientId || !clientSecret || !callbackUrl) {
    throw new ApiError(500, "GitHub OAuth is not configured on server.");
  }

  return { clientId, clientSecret, callbackUrl };
};

const getPrimaryEmail = (emails: Array<{ email: string; primary: boolean; verified: boolean }>): string | null => {
  const preferred = emails.find((entry) => entry.primary && entry.verified);
  if (preferred) {
    return preferred.email;
  }

  const verified = emails.find((entry) => entry.verified);
  return verified?.email ?? null;
};

export const getGithubAuthorizeUrl = (state: string): string => {
  const { clientId, callbackUrl } = getGithubConfig();
  const scope = env.githubOauthScopes;

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callbackUrl,
    scope,
    state,
    allow_signup: "true"
  });

  return `https://github.com/login/oauth/authorize?${params.toString()}`;
};

export const getGithubProfileFromCode = async (code: string): Promise<GitHubProfile> => {
  const { clientId, clientSecret, callbackUrl } = getGithubConfig();

  const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json"
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: callbackUrl
    })
  });

  if (!tokenResponse.ok) {
    throw new ApiError(502, "Unable to exchange GitHub code for token.");
  }

  const tokenJson = githubTokenSchema.parse(await tokenResponse.json());

  if (tokenJson.error || !tokenJson.access_token) {
    throw new ApiError(401, tokenJson.error_description ?? "GitHub OAuth failed.");
  }

  const accessToken = tokenJson.access_token;

  const userResponse = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "FlowBoard-SaaS"
    }
  });

  if (!userResponse.ok) {
    throw new ApiError(502, "Unable to fetch GitHub profile.");
  }

  const githubUser = githubUserSchema.parse(await userResponse.json());

  const emailResponse = await fetch("https://api.github.com/user/emails", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "FlowBoard-SaaS"
    }
  });

  const emails = emailResponse.ok ? githubEmailSchema.parse(await emailResponse.json()) : [];

  const resolvedEmail =
    getPrimaryEmail(emails) ??
    githubUser.email ??
    `${githubUser.login.toLowerCase()}@users.noreply.github.local`;

  return {
    githubId: String(githubUser.id),
    login: githubUser.login,
    name: githubUser.name ?? githubUser.login,
    email: resolvedEmail.toLowerCase(),
    avatarUrl: githubUser.avatar_url ?? null,
    accessToken
  };
};

export const upsertUserFromGithub = async (profile: GitHubProfile) => {
  const existingByGithubId = await prisma.user.findUnique({
    where: { githubId: profile.githubId }
  });

  if (existingByGithubId) {
    return prisma.user.update({
      where: { id: existingByGithubId.id },
      data: {
        name: profile.name,
        email: profile.email,
        emailVerifiedAt: new Date(),
        githubUsername: profile.login,
        githubAccessToken: profile.accessToken,
        avatarUrl: profile.avatarUrl
      }
    });
  }

  const existingByEmail = await prisma.user.findUnique({
    where: { email: profile.email }
  });

  if (existingByEmail) {
    return prisma.user.update({
      where: { id: existingByEmail.id },
      data: {
        emailVerifiedAt: existingByEmail.emailVerifiedAt ?? new Date(),
        githubId: profile.githubId,
        githubUsername: profile.login,
        githubAccessToken: profile.accessToken,
        avatarUrl: profile.avatarUrl
      }
    });
  }

  return prisma.user.create({
    data: {
      name: profile.name,
      email: profile.email,
      passwordHash: await hashPassword(randomUUID()),
      emailVerifiedAt: new Date(),
      githubId: profile.githubId,
      githubUsername: profile.login,
      githubAccessToken: profile.accessToken,
      avatarUrl: profile.avatarUrl
    }
  });
};

const parseRepository = (repository: string): { owner: string; repo: string } => {
  const [owner, repo] = repository.split("/");
  if (!owner || !repo) {
    throw new ApiError(400, "Repository must match owner/repo.");
  }

  return { owner, repo };
};

const githubHeaders = (accessToken: string, includeJsonContentType = false): Record<string, string> => ({
  Authorization: `Bearer ${accessToken}`,
  Accept: "application/vnd.github+json",
  ...(includeJsonContentType ? { "Content-Type": "application/json" } : {}),
  "User-Agent": "FlowBoard-SaaS"
});

const getGithubActorAccessToken = async (actorUserId: string): Promise<string> => {
  const actor = await prisma.user.findUnique({
    where: { id: actorUserId },
    select: { githubAccessToken: true }
  });

  if (!actor?.githubAccessToken) {
    throw new ApiError(400, "Your account is not connected to GitHub. Use GitHub sign-in first.");
  }

  return actor.githubAccessToken;
};

export const parseRepositoryFromIssueUrl = (issueUrl: string): string | null => {
  try {
    const url = new URL(issueUrl);
    const segments = url.pathname.split("/").filter(Boolean);
    if (segments.length >= 4 && segments[2] === "issues") {
      return `${segments[0]}/${segments[1]}`;
    }
  } catch {
    return null;
  }

  return null;
};

export const parseIssueNumberFromUrl = (issueUrl: string): number | null => {
  try {
    const url = new URL(issueUrl);
    const segments = url.pathname.split("/").filter(Boolean);
    if (segments.length >= 4 && segments[2] === "issues") {
      const parsed = Number(segments[3]);
      return Number.isFinite(parsed) ? parsed : null;
    }
  } catch {
    return null;
  }

  return null;
};

const fetchGithubCollaborators = async (accessToken: string, repository: string) => {
  const { owner, repo } = parseRepository(repository);

  const collaboratorsResponse = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/collaborators?per_page=100`,
    {
      headers: {
        ...githubHeaders(accessToken)
      }
    }
  );

  if (!collaboratorsResponse.ok) {
    throw new ApiError(400, "Unable to fetch repository collaborators from GitHub.");
  }

  const collaborators = z.array(githubUserSchema).parse(await collaboratorsResponse.json());
  return collaborators;
};

const fetchGithubIssues = async (
  accessToken: string,
  repository: string,
  state: "open" | "closed" | "all" = "open"
) => {
  const { owner, repo } = parseRepository(repository);

  const issuesResponse = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues?state=${state}&per_page=100`,
    {
      headers: {
        ...githubHeaders(accessToken)
      }
    }
  );

  if (!issuesResponse.ok) {
    throw new ApiError(400, "Unable to fetch repository issues from GitHub.");
  }

  const issues = z.array(githubIssueSchema).parse(await issuesResponse.json());
  return issues.filter((issue) => issue.pull_request === undefined);
};

const fetchPublicGithubUser = async (accessToken: string, login: string) => {
  const response = await fetch(`https://api.github.com/users/${encodeURIComponent(login)}`, {
    headers: {
      ...githubHeaders(accessToken)
    }
  });

  if (!response.ok) {
    return null;
  }

  return githubUserSchema.parse(await response.json());
};

const fetchGithubIssueComments = async (accessToken: string, repository: string, issueNumber: number) => {
  const { owner, repo } = parseRepository(repository);

  const commentsResponse = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${issueNumber}/comments?per_page=100`,
    {
      headers: {
        ...githubHeaders(accessToken)
      }
    }
  );

  if (!commentsResponse.ok) {
    throw new ApiError(400, "Unable to fetch issue comments from GitHub.");
  }

  return z.array(githubIssueCommentSchema).parse(await commentsResponse.json());
};

const ensureLocalUserFromGithubIdentity = async ({
  githubId,
  login,
  name,
  avatarUrl
}: {
  githubId: string;
  login: string;
  name?: string | null;
  avatarUrl?: string | null;
}) => {
  const fallbackEmail = `${login.toLowerCase()}.${githubId}@users.noreply.github.local`;
  const displayName = name ?? login;

  const existingByGithubId = await prisma.user.findUnique({
    where: { githubId }
  });

  if (existingByGithubId) {
    return prisma.user.update({
      where: { id: existingByGithubId.id },
      data: {
        name: displayName,
        emailVerifiedAt: existingByGithubId.emailVerifiedAt ?? new Date(),
        githubUsername: login,
        avatarUrl: avatarUrl ?? existingByGithubId.avatarUrl
      }
    });
  }

  const existingByEmail = await prisma.user.findUnique({
    where: { email: fallbackEmail }
  });

  if (existingByEmail) {
    return prisma.user.update({
      where: { id: existingByEmail.id },
      data: {
        name: displayName,
        emailVerifiedAt: existingByEmail.emailVerifiedAt ?? new Date(),
        githubId,
        githubUsername: login,
        avatarUrl: avatarUrl ?? existingByEmail.avatarUrl
      }
    });
  }

  return prisma.user.create({
    data: {
      name: displayName,
      email: fallbackEmail,
      passwordHash: await hashPassword(randomUUID()),
      emailVerifiedAt: new Date(),
      githubId,
      githubUsername: login,
      avatarUrl: avatarUrl ?? null
    }
  });
};

export const syncRepositoryCollaboratorsToBoard = async (
  boardId: string,
  repository: string,
  actorUserId: string,
  defaultRole: BoardRole = "MEMBER"
): Promise<number> => {
  const [accessToken, actor] = await Promise.all([
    getGithubActorAccessToken(actorUserId),
    prisma.user.findUnique({
      where: { id: actorUserId },
      select: { githubId: true }
    })
  ]);

  const collaborators = await fetchGithubCollaborators(accessToken, repository);
  const filtered = collaborators.filter((collaborator) => String(collaborator.id) !== actor?.githubId);

  let linkedCount = 0;

  for (const collaborator of filtered) {
    const publicProfile = await fetchPublicGithubUser(accessToken, collaborator.login);
    const email =
      publicProfile?.email?.toLowerCase() ?? `${collaborator.login.toLowerCase()}@users.noreply.github.local`;

    const user = await prisma.user.upsert({
      where: { githubId: String(collaborator.id) },
      update: {
        name: publicProfile?.name ?? collaborator.name ?? collaborator.login,
        email,
        emailVerifiedAt: new Date(),
        githubUsername: collaborator.login,
        avatarUrl: collaborator.avatar_url ?? null
      },
      create: {
        name: publicProfile?.name ?? collaborator.name ?? collaborator.login,
        email,
        passwordHash: await hashPassword(randomUUID()),
        emailVerifiedAt: new Date(),
        githubId: String(collaborator.id),
        githubUsername: collaborator.login,
        avatarUrl: collaborator.avatar_url ?? null
      }
    });

    await prisma.boardMember.upsert({
      where: {
        boardId_userId: {
          boardId,
          userId: user.id
        }
      },
      create: {
        boardId,
        userId: user.id,
        role: defaultRole,
        invitedById: actorUserId
      },
      update: {}
    });

    linkedCount += 1;
  }

  return linkedCount;
};

export const syncRepositoryIssuesToBoard = async (
  boardId: string,
  repository: string,
  actorUserId: string
): Promise<number> => {
  const accessToken = await getGithubActorAccessToken(actorUserId);

  const [issues, board] = await Promise.all([
    fetchGithubIssues(accessToken, repository, "all"),
    prisma.board.findUnique({
      where: { id: boardId },
      select: {
        id: true,
        githubOpenListId: true,
        githubClosedListId: true,
        lists: {
          orderBy: { position: "asc" },
          select: {
            id: true,
            title: true,
            position: true
          }
        }
      }
    })
  ]);

  if (!board) {
    throw new ApiError(404, "Board not found.");
  }

  let openIssuesList =
    (board.githubOpenListId
      ? board.lists.find((list) => list.id === board.githubOpenListId)
      : null) ??
    board.lists.find((list) => list.title.toLowerCase() === "github issues");
  let closedIssuesList =
    (board.githubClosedListId
      ? board.lists.find((list) => list.id === board.githubClosedListId)
      : null) ??
    board.lists.find((list) => list.title.toLowerCase() === "issue close");

  const maxExistingPosition = board.lists.reduce((max, list) => Math.max(max, list.position), 0);
  if (!openIssuesList) {
    openIssuesList = await prisma.boardList.create({
      data: {
        boardId,
        title: "GitHub Issues",
        position: maxExistingPosition + 1024
      }
    });
  }

  if (!closedIssuesList) {
    const basePosition = Math.max(maxExistingPosition, openIssuesList.position);
    closedIssuesList = await prisma.boardList.create({
      data: {
        boardId,
        title: "Issue close",
        position: basePosition + 1024
      }
    });
  }

  if (board.githubOpenListId !== openIssuesList.id || board.githubClosedListId !== closedIssuesList.id) {
    await prisma.board.update({
      where: { id: boardId },
      data: {
        githubOpenListId: openIssuesList.id,
        githubClosedListId: closedIssuesList.id
      }
    });
  }

  const managedListIds = new Set([openIssuesList.id, closedIssuesList.id]);

  let syncedCount = 0;
  let openIndex = 0;
  let closedIndex = 0;

  for (const issue of issues) {
    const isClosed = issue.state === "closed";
    const cardPosition = ((isClosed ? closedIndex : openIndex) + 1) * 1024;
    const destinationListId = isClosed ? closedIssuesList.id : openIssuesList.id;
    if (isClosed) {
      closedIndex += 1;
    } else {
      openIndex += 1;
    }

    const existingCard = await prisma.card.findUnique({
      where: {
        githubIssueId: String(issue.id)
      },
      select: {
        id: true,
        listId: true
      }
    });

    // Preserve manual moves: only auto-place cards when they are in managed GitHub lists.
    const targetListId =
      existingCard && !managedListIds.has(existingCard.listId)
        ? existingCard.listId
        : destinationListId;

    const card = await prisma.card.upsert({
      where: {
        githubIssueId: String(issue.id)
      },
      update: {
        listId: targetListId,
        title: issue.title,
        description: issue.body ?? issue.html_url,
        githubIssueNumber: issue.number,
        githubIssueUrl: issue.html_url,
        position: cardPosition
      },
      create: {
        listId: targetListId,
        title: issue.title,
        description: issue.body ?? issue.html_url,
        githubIssueId: String(issue.id),
        githubIssueNumber: issue.number,
        githubIssueUrl: issue.html_url,
        createdById: actorUserId,
        position: cardPosition
      }
    });

    for (const issueLabel of issue.labels) {
      const normalizedColor = issueLabel.color.startsWith("#") ? issueLabel.color : `#${issueLabel.color}`;

      const label = await prisma.label.upsert({
        where: {
          boardId_name: {
            boardId,
            name: issueLabel.name
          }
        },
        update: {
          color: normalizedColor
        },
        create: {
          boardId,
          name: issueLabel.name,
          color: normalizedColor
        }
      });

      await prisma.cardLabel.upsert({
        where: {
          cardId_labelId: {
            cardId: card.id,
            labelId: label.id
          }
        },
        update: {},
        create: {
          cardId: card.id,
          labelId: label.id
        }
      });
    }

    for (const assignee of issue.assignees) {
      const user = await prisma.user.findFirst({
        where: {
          OR: [{ githubId: String(assignee.id) }, { githubUsername: assignee.login }]
        },
        select: { id: true }
      });

      if (!user) {
        continue;
      }

      const membership = await prisma.boardMember.findUnique({
        where: {
          boardId_userId: {
            boardId,
            userId: user.id
          }
        }
      });

      if (!membership) {
        continue;
      }

      await prisma.cardAssignee.upsert({
        where: {
          cardId_userId: {
            cardId: card.id,
            userId: user.id
          }
        },
        update: {},
        create: {
          cardId: card.id,
          userId: user.id
        }
      });
    }

    syncedCount += 1;
  }

  return syncedCount;
};

export const syncIssueCommentsToBoard = async (
  boardId: string,
  repository: string,
  actorUserId: string
): Promise<number> => {
  const accessToken = await getGithubActorAccessToken(actorUserId);
  const cards = await prisma.card.findMany({
    where: {
      list: {
        boardId
      },
      OR: [{ githubIssueNumber: { not: null } }, { githubIssueUrl: { not: null } }]
    },
    select: {
      id: true,
      githubIssueNumber: true,
      githubIssueUrl: true
    }
  });

  let syncedCount = 0;

  for (const card of cards) {
    const issueNumber =
      card.githubIssueNumber ??
      (card.githubIssueUrl ? parseIssueNumberFromUrl(card.githubIssueUrl) : null);

    if (!issueNumber) {
      continue;
    }

    const comments = await fetchGithubIssueComments(accessToken, repository, issueNumber);

    for (const comment of comments) {
      const author = await ensureLocalUserFromGithubIdentity({
        githubId: String(comment.user.id),
        login: comment.user.login,
        name: comment.user.login,
        avatarUrl: comment.user.avatar_url ?? null
      });

      await prisma.cardNote.upsert({
        where: {
          githubCommentId: String(comment.id)
        },
        update: {
          cardId: card.id,
          authorId: author.id,
          content: comment.body,
          source: "GITHUB",
          githubCommentUrl: comment.html_url
        },
        create: {
          cardId: card.id,
          authorId: author.id,
          content: comment.body,
          source: "GITHUB",
          githubCommentId: String(comment.id),
          githubCommentUrl: comment.html_url,
          createdAt: new Date(comment.created_at)
        }
      });

      syncedCount += 1;
    }
  }

  return syncedCount;
};

export const resolveGithubSyncActorForBoard = async (
  boardId: string,
  preferredUserId?: string
): Promise<string | null> => {
  if (preferredUserId) {
    const preferred = await prisma.user.findUnique({
      where: { id: preferredUserId },
      select: { id: true, githubAccessToken: true }
    });
    if (preferred?.githubAccessToken) {
      return preferred.id;
    }
  }

  const board = await prisma.board.findUnique({
    where: { id: boardId },
    select: {
      ownerId: true,
      owner: {
        select: {
          githubAccessToken: true
        }
      }
    }
  });

  if (board?.owner?.githubAccessToken) {
    return board.ownerId;
  }

  const memberWithToken = await prisma.boardMember.findFirst({
    where: {
      boardId,
      user: {
        githubAccessToken: {
          not: null
        }
      }
    },
    select: {
      userId: true
    }
  });

  return memberWithToken?.userId ?? null;
};

export const githubWebUrlForBoard = (repository: string): string => {
  return `https://github.com/${repository}`;
};

export const postIssueCommentToGithub = async ({
  actorUserId,
  repository,
  issueNumber,
  noteContent,
  authorName
}: {
  actorUserId: string;
  repository: string;
  issueNumber: number;
  noteContent: string;
  authorName: string;
}): Promise<{ id: string; url: string; body: string }> => {
  const accessToken = await getGithubActorAccessToken(actorUserId);

  const { owner, repo } = parseRepository(repository);
  const commentResponse = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${issueNumber}/comments`,
    {
      method: "POST",
      headers: {
        ...githubHeaders(accessToken, true)
      },
      body: JSON.stringify({
        body: `FlowBoard note by ${authorName}\n\n${noteContent}`
      })
    }
  );

  if (!commentResponse.ok) {
    throw new ApiError(400, "Unable to send card note to linked GitHub issue.");
  }

  const comment = githubIssueCommentMutationSchema.parse(await commentResponse.json());
  return {
    id: String(comment.id),
    url: comment.html_url,
    body: comment.body
  };
};

export const updateIssueCommentOnGithub = async ({
  actorUserId,
  repository,
  commentId,
  noteContent,
  authorName
}: {
  actorUserId: string;
  repository: string;
  commentId: string;
  noteContent: string;
  authorName: string;
}): Promise<void> => {
  const accessToken = await getGithubActorAccessToken(actorUserId);
  const { owner, repo } = parseRepository(repository);
  const response = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/comments/${encodeURIComponent(commentId)}`,
    {
      method: "PATCH",
      headers: {
        ...githubHeaders(accessToken, true)
      },
      body: JSON.stringify({
        body: `FlowBoard note by ${authorName}\n\n${noteContent}`
      })
    }
  );

  if (!response.ok) {
    throw new ApiError(400, "Unable to update linked GitHub comment.");
  }

  githubIssueCommentMutationSchema.parse(await response.json());
};

export const deleteIssueCommentOnGithub = async ({
  actorUserId,
  repository,
  commentId
}: {
  actorUserId: string;
  repository: string;
  commentId: string;
}): Promise<void> => {
  const accessToken = await getGithubActorAccessToken(actorUserId);
  const { owner, repo } = parseRepository(repository);
  const response = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/comments/${encodeURIComponent(commentId)}`,
    {
      method: "DELETE",
      headers: {
        ...githubHeaders(accessToken)
      }
    }
  );

  if (!response.ok) {
    throw new ApiError(400, "Unable to delete linked GitHub comment.");
  }
};

export const setIssueAssigneesOnGithub = async ({
  actorUserId,
  repository,
  issueNumber,
  assignees
}: {
  actorUserId: string;
  repository: string;
  issueNumber: number;
  assignees: string[];
}): Promise<void> => {
  const accessToken = await getGithubActorAccessToken(actorUserId);
  const { owner, repo } = parseRepository(repository);

  const response = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${issueNumber}`,
    {
      method: "PATCH",
      headers: {
        ...githubHeaders(accessToken, true)
      },
      body: JSON.stringify({
        assignees
      })
    }
  );

  if (!response.ok) {
    throw new ApiError(400, "Unable to sync card assignees to linked GitHub issue.");
  }
};
