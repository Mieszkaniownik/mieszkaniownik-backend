import { ConflictException } from "@nestjs/common";

import type { AdminAuditService } from "../database/admin-audit.service";
import type { DatabaseService } from "../database/database.service";
import type { DiscordService } from "../notification/services/discord.service";
import type { EmailService } from "../notification/services/email.service";
import type { OAuthRefreshService } from "../notification/services/oauth-refresh.service";
import type { ScraperControlService } from "../scraper/scraper-control.service";
import { AdminService } from "./admin.service";

jest.mock("ioredis", () =>
  jest.fn().mockImplementation(() => ({ disconnect: jest.fn() })),
);

describe("AdminService.deleteAllOffers", () => {
  function build(running: boolean) {
    const deleteMany = jest.fn().mockResolvedValue({ count: 7 });
    const log = jest.fn().mockResolvedValue(undefined);
    const service = new AdminService(
      { offer: { deleteMany } } as unknown as DatabaseService,
      { log } as unknown as AdminAuditService,
      {
        status: jest.fn().mockResolvedValue({ running }),
      } as unknown as ScraperControlService,
      {} as EmailService,
      {} as OAuthRefreshService,
      {} as DiscordService,
    );
    return { service, deleteMany, log };
  }

  it("deletes all offers and writes an audit entry", async () => {
    const { service, deleteMany, log } = build(false);

    await expect(service.deleteAllOffers("admin@example.com")).resolves.toEqual(
      { deleted: 7 },
    );
    expect(deleteMany).toHaveBeenCalledWith({});
    expect(log).toHaveBeenCalledWith(
      "admin@example.com",
      "admin.offers.delete-all",
      { deleted: 7 },
    );
  });

  it("refuses while a scraper run is active", async () => {
    const { service, deleteMany } = build(true);

    await expect(
      service.deleteAllOffers("admin@example.com"),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(deleteMany).not.toHaveBeenCalled();
  });
});
