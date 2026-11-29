import type { NextFunction, Request, Response } from "express";

function containsNullByte(value: unknown, depth = 0): boolean {
  if (depth > 10) return false;
  if (typeof value === "string") return value.includes("\u0000");
  if (Array.isArray(value)) {
    return value.some((item) => containsNullByte(item, depth + 1));
  }
  if (value !== null && typeof value === "object") {
    return Object.entries(value).some(
      ([key, item]) =>
        key.includes("\u0000") || containsNullByte(item, depth + 1),
    );
  }
  return false;
}

export function rejectNullBytes(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  if (
    containsNullByte(request.query) ||
    containsNullByte(request.body) ||
    request.url.includes("%00")
  ) {
    response
      .status(400)
      .json({ statusCode: 400, message: "Invalid request", error: "Bad Request" });
    return;
  }
  next();
}
