import { Module } from "@nestjs/common";
import { PassportModule } from "@nestjs/passport";

import { CoreModule } from "../core/core.module";
import { DatabaseModule } from "../database/database.module";
import { NotificationModule } from "../notification/notification.module";
import { UserModule } from "../user/user.module";
import { AuthTokenService } from "./auth-token.service";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { OAuthExchangeService } from "./oauth-exchange.service";
import { DiscordStrategy } from "./strategies/discord.strategy";
import { GoogleStrategy } from "./strategies/google.strategy";
import { JwtStrategy } from "./strategies/jwt.strategy";

const providers: (
  | typeof AuthService
  | typeof AuthTokenService
  | typeof OAuthExchangeService
  | typeof JwtStrategy
  | typeof GoogleStrategy
  | typeof DiscordStrategy
)[] = [AuthService, AuthTokenService, OAuthExchangeService, JwtStrategy];

if (
  process.env.GOOGLE_CLIENT_ID !== undefined &&
  process.env.GOOGLE_CLIENT_SECRET !== undefined
) {
  providers.push(GoogleStrategy);
} else {
  console.warn(
    "Google OAuth disabled: Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET",
  );
}

if (
  process.env.DISCORD_CLIENT_ID !== undefined &&
  process.env.DISCORD_CLIENT_SECRET !== undefined
) {
  providers.push(DiscordStrategy);
} else {
  console.warn(
    "Discord OAuth disabled: Missing DISCORD_CLIENT_ID or DISCORD_CLIENT_SECRET",
  );
}

@Module({
  controllers: [AuthController],
  providers,
  imports: [
    DatabaseModule,
    UserModule,
    PassportModule.register({ defaultStrategy: "jwt" }),
    CoreModule,
    NotificationModule,
  ],
  exports: [AuthService],
})
export class AuthModule {}
