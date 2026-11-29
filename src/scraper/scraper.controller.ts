import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";

import { AuthGuard } from "../auth/auth.guard";
import type { UserRequest } from "../auth/dto/user-request";
import { Roles } from "../auth/roles/role.decorator";
import { RoleGuard } from "../auth/roles/role.guard";
import { AdminAuditService } from "../database/admin-audit.service";
import { Role } from "../generated/prisma/client";
import { ScrapeRequestDto } from "./dto/scrape-request.dto";
import { ScraperControlService } from "./scraper-control.service";
import { ScraperService, SortOrder } from "./scraper.service";
import { OtodomAuthService } from "./services/otodom-auth.service";

@ApiTags("scraper")
@ApiBearerAuth("access-token")
@UseGuards(AuthGuard, RoleGuard)
@Roles(Role.ADMIN)
@Controller("scraper")
export class ScraperController {
  constructor(
    private readonly scraperService: ScraperService,
    private readonly otodomAuth: OtodomAuthService,
    private readonly control: ScraperControlService,
    private readonly audit: AdminAuditService,
  ) {}

  @Get("status")
  @ApiOperation({
    summary: "Get scraper control state and queue status",
  })
  @ApiResponse({
    status: 200,
    description: "Scraper status retrieved",
  })
  async getStatus() {
    return this.control.status();
  }

  @Post("start")
  @ApiOperation({
    summary: "Enable scheduled scraping and resume queues",
  })
  @ApiResponse({
    status: 200,
    description: "Scraper enabled",
  })
  async startScraping(@Req() request: UserRequest) {
    const state = await this.control.start(request.user.email);
    return { message: "Scraper enabled", enabled: state.enabled };
  }

  @Post("stop")
  @ApiOperation({
    summary: "Disable scheduled scraping and pause queues",
  })
  @ApiResponse({
    status: 200,
    description: "Scraper disabled",
  })
  async stopScraping(@Req() request: UserRequest) {
    const state = await this.control.stop(request.user.email);
    return { message: "Scraper disabled", enabled: state.enabled };
  }

  @Post("run-once")
  @ApiOperation({
    summary: "Run the scraper once without changing the schedule",
  })
  @ApiResponse({ status: 200, description: "Scraper run finished" })
  @ApiResponse({ status: 409, description: "Scraper disabled or busy" })
  async runOnce(@Req() request: UserRequest) {
    return this.scraperService.runOnce(request.user.email);
  }

  @Post("start-with-sort")
  @ApiOperation({
    summary: "Run the scraper once with a custom sort order",
  })
  @ApiResponse({
    status: 200,
    description: "Scraper run finished with sort order",
  })
  @ApiResponse({ status: 409, description: "Scraper disabled or busy" })
  async startScrapingWithSort(
    @Req() request: UserRequest,
    @Body() body: ScrapeRequestDto,
  ) {
    const { sortOrder = SortOrder.NEWEST } = body;
    return this.scraperService.runOnce(request.user.email, sortOrder);
  }

  @Get("otodom-auth/status")
  @ApiOperation({
    summary: "Check Otodom authentication status",
  })
  @ApiResponse({
    status: 200,
    description: "Authentication status retrieved",
  })
  async getOtodomAuthStatus() {
    try {
      const status = await this.otodomAuth.getAuthStatus();
      return {
        ...status,
        message: status.authenticated
          ? "Otodom authentication is active"
          : status.configured
            ? "Otodom authentication configured but not active"
            : "Otodom authentication not configured",
      };
    } catch (error) {
      console.error("Error getting auth status:", error);
      throw error;
    }
  }

  @Post("otodom-auth/refresh")
  @ApiOperation({
    summary: "Force refresh Otodom authentication",
  })
  @ApiResponse({
    status: 200,
    description: "Authentication refreshed successfully",
  })
  @ApiResponse({
    status: 500,
    description: "Authentication refresh failed",
  })
  async refreshOtodomAuth(@Req() request: UserRequest) {
    try {
      const auth = await this.otodomAuth.forceReauth();
      const success = auth !== null;
      await this.audit.log(request.user.email, "scraper.otodom-auth.refresh", {
        success,
      });
      const message = success
        ? "Otodom authentication refreshed successfully"
        : "Failed to refresh Otodom authentication";
      return {
        success,
        message,
        cookieCount: auth?.cookies.length,
      };
    } catch (error) {
      console.error("Error refreshing auth:", error);
      throw error;
    }
  }

  @Post("otodom-auth/import")
  @ApiOperation({
    summary: "Import an Otodom session exported from a normal browser",
    description:
      "Log in to otodom.pl by hand in a regular browser, export its cookies " +
      "(Cookie-Editor JSON, DevTools JSON, or a raw Cookie header) and post " +
      'them here as `{ "cookies": [...] }` or `{ "cookies": "a=b; c=d" }`. ' +
      "Only otodom.pl cookies are kept.",
  })
  @ApiResponse({ status: 201, description: "Session imported" })
  @ApiResponse({ status: 400, description: "No usable otodom.pl cookies" })
  async importOtodomCookies(
    @Req() request: UserRequest,
    @Body() body: unknown,
  ) {
    let result: Awaited<ReturnType<OtodomAuthService["importCookies"]>>;
    try {
      result = await this.otodomAuth.importCookies(body);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : "Invalid cookie import",
      );
    }
    await this.audit.log(request.user.email, "scraper.otodom-auth.import", {
      cookieCount: result.cookieCount,
      hasRefreshToken: result.hasRefreshToken,
    });
    return {
      success: true,
      message: result.hasRefreshToken
        ? "Otodom session imported"
        : "Otodom session imported, but without refresh_token: view counts will stop working once the access token expires",
      cookieCount: result.cookieCount,
      hasRefreshToken: result.hasRefreshToken,
      expiresAt: new Date(result.expiresAt).toISOString(),
    };
  }

  @Post("otodom-auth/clear")
  @ApiOperation({
    summary: "Clear cached Otodom authentication",
  })
  @ApiResponse({
    status: 200,
    description: "Authentication cache cleared",
  })
  async clearOtodomAuth(@Req() request: UserRequest) {
    try {
      await this.otodomAuth.clearAuth();
      await this.audit.log(request.user.email, "scraper.otodom-auth.clear");
      return {
        success: true,
        message: "Otodom authentication cache cleared",
      };
    } catch (error) {
      console.error("Error clearing auth:", error);
      throw error;
    }
  }
}
