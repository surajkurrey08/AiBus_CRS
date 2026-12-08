import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { logger } from "../config/logger.js";
import { AppError } from "../utils/errors.js";

export function errorHandler(
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
) {
  let status = 500,
    code = "INTERNAL_ERROR",
    message = "The request could not be completed";
  if (error instanceof AppError) {
    status = error.status;
    code = error.code;
    message = error.message;
  } else if (error instanceof ZodError) {
    status = 400;
    code = "VALIDATION_ERROR";
    message = error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
  } else if ((error as { code?: number })?.code === 11000) {
    status = 409;
    code = "DUPLICATE_RECORD";
    const dupErr = error as {
      keyPattern?: Record<string, unknown>;
      keyValue?: Record<string, unknown>;
    };
    const fields = Object.keys(dupErr?.keyPattern || dupErr?.keyValue || {});
    logger.warn({ requestId: req.requestId, code, fields }, "Duplicate key conflict");
    message = fields.length
      ? `A record with this ${fields.join(" / ")} already exists`
      : "A record with this identifier already exists";
  } else if ((error as { name?: string })?.name === "CastError") {
    status = 400;
    code = "INVALID_ID";
    message = "Invalid record identifier";
  } else if ((error as { name?: string })?.name === "ValidationError") {
    status = 400;
    code = "VALIDATION_ERROR";
    const errors = (error as { errors?: Record<string, { message?: string }> })?.errors;
    const details = errors
      ? Object.entries(errors)
          .map(([field, err]) => `${field}: ${err?.message || "Invalid value"}`)
          .join("; ")
      : "";
    message = details || "Validation failed";
  } else if ((error as { type?: string })?.type === "entity.parse.failed") {
    status = 400;
    code = "INVALID_JSON";
    message = "Request body must be valid JSON";
  } else if ((error as { type?: string })?.type === "entity.too.large") {
    status = 413;
    code = "REQUEST_TOO_LARGE";
    message = "Request body exceeds this endpoint's size limit";
  } else if ((error as { code?: string })?.code === "LIMIT_FILE_SIZE") {
    status = 413;
    code = "FILE_TOO_LARGE";
    message = "Image exceeds 5 MB limit";
  }
  if (status >= 500) {
    const details = error as { name?: string; message?: string; stack?: string };
    logger.error(
      {
        requestId: req.requestId,
        code,
        errorName: details?.name,
        errorMessage: details?.message,
        errorStack: details?.stack,
      },
      "Request failed",
    );
  }
  res
    .status(status)
    .json({ error: { code, message, requestId: req.requestId } });
}
