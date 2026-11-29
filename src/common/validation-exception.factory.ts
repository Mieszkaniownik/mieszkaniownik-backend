import type { ValidationError } from "class-validator";

import { BadRequestException } from "@nestjs/common";

const GENERIC_CONSTRAINTS = new Set(["isEnum", "isIn"]);

function collect(errors: ValidationError[], prefix = ""): string[] {
  const messages: string[] = [];
  for (const error of errors) {
    const path = prefix === "" ? error.property : `${prefix}.${error.property}`;
    for (const [name, message] of Object.entries(error.constraints ?? {})) {
      messages.push(
        GENERIC_CONSTRAINTS.has(name) ? `${path} is invalid` : message,
      );
    }
    if (error.children !== undefined && error.children.length > 0) {
      messages.push(...collect(error.children, path));
    }
  }
  return messages;
}

export function validationExceptionFactory(
  errors: ValidationError[],
): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    message: collect(errors),
    error: "Bad Request",
  });
}
