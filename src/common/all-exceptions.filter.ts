import type { Request, Response } from "express";

import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";

import { Prisma } from "../generated/prisma/client";

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request>();

    if (exception instanceof HttpException) {
      response.status(exception.getStatus()).json(exception.getResponse());
      return;
    }

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = "Internal server error";

    if (
      exception instanceof Prisma.PrismaClientValidationError ||
      exception instanceof Prisma.PrismaClientKnownRequestError
    ) {
      if (
        exception instanceof Prisma.PrismaClientKnownRequestError &&
        exception.code === "P2002"
      ) {
        status = HttpStatus.CONFLICT;
        message = "Resource already exists";
      } else if (
        exception instanceof Prisma.PrismaClientKnownRequestError &&
        exception.code === "P2025"
      ) {
        status = HttpStatus.NOT_FOUND;
        message = "Resource not found";
      } else {
        status = HttpStatus.BAD_REQUEST;
        message = "Invalid request";
      }
    }

    this.logger.error(
      `${request.method} ${request.path} -> ${String(status)}`,
      exception instanceof Error ? exception.stack : String(exception),
    );

    response.status(status).json({
      statusCode: status,
      message,
      error: HttpStatus[status],
    });
  }
}
