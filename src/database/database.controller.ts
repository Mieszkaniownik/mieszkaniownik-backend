import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
import { Role } from "../generated/prisma/client";
import { AdminAuditService } from "./admin-audit.service";
import { DatabaseService } from "./database.service";
import { ClearDatabaseDto } from "./dto/clear-database.dto";
import type { DatabaseRequest } from "./dto/database-request";
import type { DatabaseStatsDto } from "./dto/database-stats.dto";

@Controller("database")
@ApiTags("database")
export class DatabaseController {
  constructor(
    private databaseService: DatabaseService,
    private readonly audit: AdminAuditService,
  ) {}

  @Get("stats")
  @ApiOperation({ summary: "Get database statistics" })
  @ApiResponse({
    status: 200,
    description: "Statistics retrieved successfully",
  })
  @UseGuards(AuthGuard, RoleGuard)
  @HttpCode(HttpStatus.OK)
  @Roles(Role.ADMIN)
  @ApiBearerAuth("access-token")
  async getStats(@Req() request: DatabaseRequest): Promise<DatabaseStatsDto> {
    const stats = await this.databaseService.getStats();

    request.database = stats;

    return stats;
  }

  @Post("clear")
  @ApiOperation({ summary: "Clear all data" })
  @ApiResponse({ status: 200, description: "Data cleared successfully" })
  @UseGuards(AuthGuard, RoleGuard)
  @HttpCode(HttpStatus.OK)
  @Roles(Role.ADMIN)
  @ApiBearerAuth("access-token")
  async clearAllData(
    @Req() request: UserRequest,
    @Body() dto: ClearDatabaseDto,
  ): Promise<{ message: string }> {
    if (dto.confirm !== "CLEAR") {
      throw new BadRequestException('Send {"confirm":"CLEAR"} to clear data');
    }

    await this.audit.log(request.user.email, "database.clear");
    await this.databaseService.clearAllData();
    return { message: "All data cleared successfully" };
  }
}
