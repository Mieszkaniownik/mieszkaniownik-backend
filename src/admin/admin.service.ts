import Redis from "ioredis";

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from "@nestjs/common";

import { AdminAuditService } from "../database/admin-audit.service";
import { DatabaseService } from "../database/database.service";
import { Role } from "../generated/prisma/client";
import { DiscordService } from "../notification/services/discord.service";
import { EmailService } from "../notification/services/email.service";
import { OAuthRefreshService } from "../notification/services/oauth-refresh.service";
import { ScraperControlService } from "../scraper/scraper-control.service";

@Injectable()
export class AdminService implements OnModuleDestroy {
  private readonly redis: Redis;

  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AdminAuditService,
    private readonly scraper: ScraperControlService,
    private readonly email: EmailService,
    private readonly oauth: OAuthRefreshService,
    private readonly discord: DiscordService,
  ) {
    this.redis = new Redis({
      host: process.env.REDIS_HOST ?? "localhost",
      port: Number.parseInt(process.env.REDIS_PORT ?? "6379", 10),
      password: process.env.REDIS_PASSWORD,
      lazyConnect: true,
      maxRetriesPerRequest: 1,
    });
  }

  onModuleDestroy() {
    this.redis.disconnect();
  }

  private async redisStatus(): Promise<{ ok: boolean; latencyMs?: number }> {
    try {
      if (this.redis.status === "wait") {
        await this.redis.connect();
      }
      const startedAt = Date.now();
      await this.redis.ping();
      return { ok: true, latencyMs: Date.now() - startedAt };
    } catch {
      return { ok: false };
    }
  }

  async getOverview() {
    const [stats, scraper, emailReady, oauth, redis, usersByRole, alerts] =
      await Promise.all([
        this.database.getStats(),
        this.scraper.status(),
        this.email.isTransporterReady(),
        this.oauth.getTokenStatus(),
        this.redisStatus(),
        this.database.user.groupBy({ by: ["role"], _count: { _all: true } }),
        this.database.alert.groupBy({ by: ["status"], _count: { _all: true } }),
      ]);

    return {
      timestamp: new Date().toISOString(),
      database: stats,
      redis,
      scraper: {
        enabled: scraper.state.enabled,
        running: scraper.running,
        lastRunAt: scraper.state.lastRunAt ?? null,
        lastFinishedAt: scraper.state.lastFinishedAt ?? null,
        lastStatus: scraper.state.lastStatus ?? null,
        lastError: scraper.state.lastError ?? null,
        queues: scraper.queues,
      },
      email: {
        transporterReady: emailReady,
        oauthConfigured: oauth.configured,
        oauthTokenValid: oauth.hasValidToken,
        oauthExpiresAt: oauth.expiresAt ?? null,
      },
      discord: {
        connected: this.discord.testConnection(),
      },
      users: Object.fromEntries(
        usersByRole.map((row) => [row.role, row._count._all]),
      ),
      alerts: Object.fromEntries(
        alerts.map((row) => [row.status, row._count._all]),
      ),
    };
  }

  async listUsers(search?: string, page = 1, limit = 20) {
    const take = Math.min(Math.max(limit, 1), 100);
    const currentPage = Math.max(page, 1);

    const where =
      search === undefined || search.trim() === ""
        ? {}
        : {
            OR: [
              { email: { contains: search, mode: "insensitive" as const } },
              { username: { contains: search, mode: "insensitive" as const } },
            ],
          };

    const [total, users] = await Promise.all([
      this.database.user.count({ where }),
      this.database.user.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (currentPage - 1) * take,
        take,
        select: {
          id: true,
          email: true,
          role: true,
          username: true,
          active: true,
          createdAt: true,
          lastLogin: true,
        },
      }),
    ]);

    return {
      total,
      page: currentPage,
      limit: take,
      users,
    };
  }

  async updateUserRole(targetEmail: string, role: Role, actorEmail: string) {
    if (targetEmail === actorEmail) {
      throw new BadRequestException("You cannot change your own role");
    }

    const target = await this.database.user.findUnique({
      where: { email: targetEmail },
    });

    if (target === null) {
      throw new NotFoundException(`User ${targetEmail} not found`);
    }

    if (target.role === Role.ADMIN && role !== Role.ADMIN) {
      const adminCount = await this.database.user.count({
        where: { role: Role.ADMIN },
      });

      if (adminCount <= 1) {
        throw new BadRequestException("Cannot demote the last admin");
      }
    }

    const updated = await this.database.user.update({
      where: { email: targetEmail },
      data: { role },
      select: {
        id: true,
        email: true,
        role: true,
        active: true,
      },
    });

    await this.audit.log(actorEmail, "admin.user.role", {
      targetEmail,
      from: target.role,
      to: role,
    });

    return updated;
  }

  async deleteAllOffers(actorEmail: string): Promise<{ deleted: number }> {
    const status = await this.scraper.status();
    if (status.running) {
      throw new ConflictException(
        "Scraper run in progress - stop the scraper and wait for it to finish first",
      );
    }

    const { count } = await this.database.offer.deleteMany({});
    await this.audit.log(actorEmail, "admin.offers.delete-all", {
      deleted: count,
    });

    return { deleted: count };
  }

  async listAudit(limit = 100) {
    return this.audit.list(limit);
  }
}
