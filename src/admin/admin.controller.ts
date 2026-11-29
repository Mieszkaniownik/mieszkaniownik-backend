import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Query,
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
import { AdminService } from "./admin.service";
import { UpdateUserRoleDto } from "./dto/update-user-role.dto";

@ApiTags("admin")
@ApiBearerAuth("access-token")
@UseGuards(AuthGuard, RoleGuard)
@Roles(Role.ADMIN)
@Controller("admin")
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get("overview")
  @ApiOperation({ summary: "Aggregated health and data overview" })
  @ApiResponse({ status: 200, description: "Overview retrieved" })
  async getOverview() {
    return this.adminService.getOverview();
  }

  @Get("users")
  @ApiOperation({ summary: "List users with search and pagination" })
  @ApiResponse({ status: 200, description: "Users retrieved" })
  async listUsers(
    @Query("search") search?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.adminService.listUsers(
      search,
      Number.parseInt(page ?? "1", 10) || 1,
      Number.parseInt(limit ?? "20", 10) || 20,
    );
  }

  @Delete("offers")
  @ApiOperation({ summary: "Delete all offers (and their matches)" })
  @ApiResponse({ status: 200, description: "Offers deleted" })
  @ApiResponse({ status: 409, description: "Scraper run in progress" })
  async deleteAllOffers(@Req() request: UserRequest) {
    return this.adminService.deleteAllOffers(request.user.email);
  }

  @Patch("users/:email/role")
  @ApiOperation({ summary: "Change a user's role" })
  @ApiResponse({ status: 200, description: "Role updated" })
  async updateUserRole(
    @Param("email") email: string,
    @Body() dto: UpdateUserRoleDto,
    @Req() request: UserRequest,
  ) {
    return this.adminService.updateUserRole(
      email,
      dto.role,
      request.user.email,
    );
  }

  @Get("audit")
  @ApiOperation({ summary: "Recent admin actions" })
  @ApiResponse({ status: 200, description: "Audit entries retrieved" })
  async listAudit(@Query("limit") limit?: string) {
    return this.adminService.listAudit(
      Number.parseInt(limit ?? "100", 10) || 100,
    );
  }
}
