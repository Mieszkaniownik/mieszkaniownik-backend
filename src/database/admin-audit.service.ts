import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";

import type { Prisma } from "../generated/prisma/client";
import { DatabaseService } from "./database.service";

const AUDIT_RETENTION_DAYS = 180;

@Injectable()
export class AdminAuditService {
  private readonly logger = new Logger(AdminAuditService.name);

  constructor(private readonly database: DatabaseService) {}

  async log(
    actorEmail: string,
    action: string,
    payload?: Prisma.InputJsonValue,
  ): Promise<void> {
    try {
      await this.database.adminAuditLog.create({
        data: {
          actorEmail,
          action,
          ...(payload === undefined ? {} : { payload }),
        },
      });
    } catch (error) {
      this.logger.error(
        `Failed to write audit log for ${action}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async purgeOld(): Promise<void> {
    const cutoff = new Date(Date.now() - AUDIT_RETENTION_DAYS * 86_400_000);
    await this.database.adminAuditLog.deleteMany({
      where: { createdAt: { lt: cutoff } },
    });
  }

  async list(limit = 100) {
    const take = Math.min(Math.max(limit, 1), 500);
    return this.database.adminAuditLog.findMany({
      orderBy: { createdAt: "desc" },
      take,
    });
  }
}
