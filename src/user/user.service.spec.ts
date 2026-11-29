import { hash, hashSync } from "bcrypt";

import {
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";

import type { DatabaseService } from "../database/database.service";
import { Role } from "../generated/prisma/client";
import type { UpdateUserDto } from "./dto/update-user.dto";
import { UserService } from "./user.service";

interface MockState {
  updatedData?: Record<string, unknown>;
}

interface DatabaseMock {
  database: {
    user: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      update: jest.Mock;
    };
  };
  state: MockState;
}

function createDatabaseMock(): DatabaseMock {
  const baseUser = {
    id: 1,
    email: "user@example.com",
    password: hashSync("OldPassword1!", 4),
    tokenVersion: 0,
    role: Role.USER,
    username: "user",
    active: true,
    googleId: null,
    discordId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const state: MockState = {};

  return {
    state,
    database: {
      user: {
        findUnique: jest.fn().mockResolvedValue(baseUser),
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest
          .fn()
          .mockImplementation(
            async ({ data }: { data: Record<string, unknown> }) => {
              await Promise.resolve();
              state.updatedData = data;
              return { ...baseUser, ...data };
            },
          ),
      },
    },
  };
}

describe("UserService.update", () => {
  it("ignores privileged fields even if supplied at runtime", async () => {
    const { database } = createDatabaseMock();
    const service = new UserService(database as unknown as DatabaseService);

    const malicious = {
      username: "new-nick",
      role: Role.ADMIN,
      active: false,
      email: "attacker@example.com",
      googleId: "attacker-google",
      discordId: "attacker-discord",
    } as unknown as UpdateUserDto;

    await service.update("user@example.com", malicious, {
      email: "user@example.com",
      role: Role.USER,
    });

    expect(database.user.update).toHaveBeenCalledWith({
      where: { email: "user@example.com" },
      data: { username: "new-nick" },
    });
  });

  it("hashes the password instead of storing it", async () => {
    const { database, state } = createDatabaseMock();
    const service = new UserService(database as unknown as DatabaseService);

    await service.update(
      "user@example.com",
      { password: "NoweHaslo1!xyz", currentPassword: "OldPassword1!" },
      { email: "user@example.com", role: Role.USER },
    );

    expect(state.updatedData?.password).not.toBe("NoweHaslo1!xyz");
    expect(String(state.updatedData?.password)).toMatch(/^\$2[aby]\$/);
    expect(state.updatedData?.tokenVersion).toEqual({ increment: 1 });
  });

  it("requires the current password to change your own password", async () => {
    const { database } = createDatabaseMock();
    const service = new UserService(database as unknown as DatabaseService);
    const self = { email: "user@example.com", role: Role.USER };

    await expect(
      service.update("user@example.com", { password: "NoweHaslo1!xyz" }, self),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      service.update(
        "user@example.com",
        { password: "NoweHaslo1!xyz", currentPassword: "wrong" },
        self,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(database.user.update).not.toHaveBeenCalled();
  });

  it("rejects a username that is taken case-insensitively", async () => {
    const { database } = createDatabaseMock();
    database.user.findFirst.mockResolvedValue({ id: 2 });
    const service = new UserService(database as unknown as DatabaseService);

    await expect(
      service.update(
        "user@example.com",
        { username: "TAKEN" },
        { email: "user@example.com", role: Role.USER },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("forbids a non-admin from updating another user", async () => {
    const { database } = createDatabaseMock();
    const service = new UserService(database as unknown as DatabaseService);

    await expect(
      service.update(
        "user@example.com",
        { username: "hacked" },
        { email: "other@example.com", role: Role.USER },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(database.user.update).not.toHaveBeenCalled();
  });
});

describe("UserService.deleteOwnAccount", () => {
  function setup(user: Record<string, unknown>, otherAdmins = 1) {
    const database = {
      user: {
        findUnique: jest.fn().mockResolvedValue(user),
        count: jest.fn().mockResolvedValue(otherAdmins),
        delete: jest.fn().mockResolvedValue(user),
      },
    };
    return {
      database,
      service: new UserService(database as unknown as DatabaseService),
    };
  }

  it("deletes an OAuth-only account without a password", async () => {
    const { database, service } = setup({
      id: 5,
      email: "oauth@example.com",
      password: null,
      role: Role.USER,
    });

    await service.deleteOwnAccount("oauth@example.com");

    expect(database.user.delete).toHaveBeenCalledWith({ where: { id: 5 } });
  });

  it("requires the correct password for accounts that have one", async () => {
    const hashed = await hash("Haslo123!", 4);
    const { database, service } = setup({
      id: 6,
      email: "pw@example.com",
      password: hashed,
      role: Role.USER,
    });

    await expect(
      service.deleteOwnAccount("pw@example.com"),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      service.deleteOwnAccount("pw@example.com", "wrong"),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(database.user.delete).not.toHaveBeenCalled();

    await service.deleteOwnAccount("pw@example.com", "Haslo123!");
    expect(database.user.delete).toHaveBeenCalledWith({ where: { id: 6 } });
  });

  it("refuses to delete the last administrator", async () => {
    const { database, service } = setup(
      { id: 1, email: "admin@example.com", password: null, role: Role.ADMIN },
      0,
    );

    await expect(
      service.deleteOwnAccount("admin@example.com"),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(database.user.delete).not.toHaveBeenCalled();
  });

  it("lets an administrator leave when another one exists", async () => {
    const { database, service } = setup({
      id: 1,
      email: "admin@example.com",
      password: null,
      role: Role.ADMIN,
    });

    await service.deleteOwnAccount("admin@example.com");

    expect(database.user.delete).toHaveBeenCalledTimes(1);
  });
});
