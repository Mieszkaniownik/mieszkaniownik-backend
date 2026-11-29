import type { Response } from "express";

import { ExecutionContext, Injectable } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";

function createOAuthCallbackGuard(strategy: string) {
  @Injectable()
  class OAuthCallbackGuard extends AuthGuard(strategy) {
    async canActivate(context: ExecutionContext): Promise<boolean> {
      try {
        return (await super.canActivate(context)) as boolean;
      } catch {
        const response = context.switchToHttp().getResponse<Response>();
        const frontendUrl = process.env.FRONTEND_URL ?? "http://localhost:5173";
        response.redirect(`${frontendUrl}/login?error=oauth_failed`);
        return false;
      }
    }
  }
  return OAuthCallbackGuard;
}

export const GoogleCallbackGuard = createOAuthCallbackGuard("google");
export const DiscordCallbackGuard = createOAuthCallbackGuard("discord");
