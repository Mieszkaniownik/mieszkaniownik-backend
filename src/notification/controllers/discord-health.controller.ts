import { Controller, Get, UseGuards } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";

import { AuthGuard } from "../../auth/auth.guard";
import { Roles } from "../../auth/roles/role.decorator";
import { RoleGuard } from "../../auth/roles/role.guard";
import { Role } from "../../generated/prisma/client";
import { DiscordService } from "../services/discord.service";

@ApiTags("health")
@ApiBearerAuth("access-token")
@Controller("health/discord")
@UseGuards(AuthGuard, RoleGuard)
@Roles(Role.ADMIN)
export class DiscordHealthController {
  constructor(private readonly discordService: DiscordService) {}

  @Get()
  @ApiOperation({
    summary: "Check Discord service health status",
  })
  @ApiResponse({
    status: 200,
    description: "Discord health check completed",
  })
  checkDiscordHealth() {
    try {
      const isConnected = this.discordService.testConnection();

      return {
        status: isConnected ? "healthy" : "unhealthy",
        service: "discord",
        timestamp: new Date().toISOString(),
        details: {
          clientReady: isConnected,
          configuration: this.getDiscordConfigStatus(),
        },
      };
    } catch (error) {
      return {
        status: "unhealthy",
        service: "discord",
        timestamp: new Date().toISOString(),
        error: error instanceof Error ? error.message : "Unknown error",
      };
    }
  }

  private getDiscordConfigStatus() {
    const hasBotToken = Boolean(process.env.DISCORD_BOT_TOKEN);

    return {
      botToken: hasBotToken,
      fallbackDisabled: !hasBotToken,
    };
  }
}
