import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { ApiError } from "../lib/api-error.js";

export const errorHandler: ErrorRequestHandler = (
  error: unknown,
  _req,
  res,
  _next
): void => {
  if (error instanceof ZodError) {
    res.status(400).json({
      error: "ValidationError",
      details: error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message
      }))
    });
    return;
  }

  if (error instanceof ApiError) {
    res.status(error.statusCode).json({
      error: "ApiError",
      message: error.message
    });
    return;
  }

  console.error(error);
  res.status(500).json({
    error: "InternalServerError",
    message: "An unexpected error occurred."
  });
};
