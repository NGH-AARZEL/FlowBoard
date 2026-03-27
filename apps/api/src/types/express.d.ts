import type { BoardRole } from "@prisma/client";

declare global {
  namespace Express {
    interface UserPayload {
      id: string;
      email: string;
      name: string;
    }

    interface Request {
      user?: UserPayload;
      boardRole?: BoardRole;
      rawBody?: string;
    }
  }
}

export {};
