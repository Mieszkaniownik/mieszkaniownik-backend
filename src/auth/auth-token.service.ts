import { createHash, randomBytes } from "node:crypto";

import { Injectable } from "@nestjs/common";

import { DatabaseService } from "../database/database.service";
import { AuthTokenType } from "../generated/prisma/client";

const TOKEN_TTL_MS: Record<AuthTokenType, number> = {
  EMAIL_VERIFICATION: 24 * 60 * 60 * 1000,
  PASSWORD_RESET: 15 * 60 * 1000,
};

@Injectable()
export class AuthTokenService {
  constructor(private readonly database: DatabaseService) {}

  private hash(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  async issue(type: AuthTokenType, userId: number): Promise<string> {
    const raw = randomBytes(32).toString("base64url");
    await this.database.authToken.create({
      data: {
        tokenHash: this.hash(raw),
        type,
        userId,
        expiresAt: new Date(Date.now() + TOKEN_TTL_MS[type]),
      },
    });
    return raw;
  }

  async consume(type: AuthTokenType, raw: string): Promise<number | null> {
    if (raw === "") {
      return null;
    }

    const token = await this.database.authToken.findUnique({
      where: { tokenHash: this.hash(raw) },
    });

    if (
      token === null ||
      token.type !== type ||
      token.usedAt !== null ||
      token.expiresAt.getTime() < Date.now()
    ) {
      return null;
    }

    await this.database.authToken.update({
      where: { id: token.id },
      data: { usedAt: new Date() },
    });

    return token.userId;
  }
}
