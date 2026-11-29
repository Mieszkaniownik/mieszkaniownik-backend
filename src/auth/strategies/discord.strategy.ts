import { Strategy as OAuth2Strategy } from "passport-oauth2";
import type { StateStore, VerifyCallback } from "passport-oauth2";

import { Injectable } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";

import { oauthStateStore } from "../oauth-state.store";

interface DiscordProfile {
  id: string;
  username: string;
  email?: string;
  avatar?: string;
  discriminator: string;
  verified?: boolean;
}

@Injectable()
export class DiscordStrategy extends PassportStrategy(
  OAuth2Strategy,
  "discord",
) {
  constructor() {
    const clientID = process.env.DISCORD_CLIENT_ID;
    const clientSecret = process.env.DISCORD_CLIENT_SECRET;

    if (
      clientID === undefined ||
      clientID === "" ||
      clientSecret === undefined ||
      clientSecret === ""
    ) {
      throw new Error(`
        Discord OAuth configuration missing!
      `);
    }

    super({
      authorizationURL: "https://discord.com/api/oauth2/authorize",
      tokenURL: "https://discord.com/api/oauth2/token",
      clientID,
      clientSecret,
      callbackURL:
        process.env.DISCORD_CALLBACK_URL ??
        "http://localhost:5001/auth/discord/callback",
      scope: ["identify", "email"],
      store: oauthStateStore as unknown as StateStore,
    });
  }

  async validate(
    accessToken: string,
    refreshToken: string,
    _profile: unknown,
    done: VerifyCallback,
  ): Promise<void> {
    try {
      const response = await fetch("https://discord.com/api/users/@me", {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Discord API error: ${response.statusText}`);
      }

      const discordProfile = (await response.json()) as DiscordProfile;

      const id = discordProfile.id;
      const username = discordProfile.username;
      const email = discordProfile.email;
      const avatar = discordProfile.avatar;

      const user = {
        discordId: id,
        email: email ?? "",
        username,
        avatar,
        accessToken,
        refreshToken,
      };

      if (
        user.discordId === "" ||
        user.email === "" ||
        discordProfile.verified !== true
      ) {
        done(new Error("Missing required profile information"));
        return;
      }

      done(null, user);
    } catch (error) {
      done(error as Error);
    }
  }
}
