import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Request,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";

import { AuthGuard } from "../auth/auth.guard";
import { Roles } from "../auth/roles/role.decorator";
import { RoleGuard } from "../auth/roles/role.guard";
import { Role } from "../generated/prisma/client";
import { DeleteAccountDto } from "./dto/delete-account.dto";
import { UpdateUserDto } from "./dto/update-user.dto";
import { UserResponseDto } from "./dto/user-response.dto";
import { UserService } from "./user.service";

@ApiTags("users")
@Controller("users")
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get()
  @ApiOperation({ summary: "Get all users" })
  @ApiResponse({
    status: 200,
    description: "List of users retrieved successfully",
  })
  @UseGuards(AuthGuard, RoleGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth("access-token")
  async findAll(): Promise<UserResponseDto[]> {
    return this.userService.findAll();
  }

  @Get(":email")
  @ApiOperation({ summary: "Get user" })
  @ApiParam({ name: "email", description: "User email" })
  @ApiResponse({
    status: 200,
    description: "User retrieved successfully",
  })
  @UseGuards(AuthGuard)
  @ApiBearerAuth("access-token")
  @ApiResponse({
    status: 404,
    description: "User not found",
  })
  async findOne(
    @Param("email") email: string,
    @Request() request: { user: { email: string; role: Role } },
  ): Promise<UserResponseDto> {
    if (request.user.role !== Role.ADMIN && request.user.email !== email) {
      throw new ForbiddenException("You can only view your own profile.");
    }
    return this.userService.findOneMetadata(email);
  }

  @Patch(":email")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Update user" })
  @ApiResponse({
    status: 200,
    description: "User updated successfully",
  })
  @ApiResponse({
    status: 400,
    description: "Bad request",
  })
  @ApiResponse({
    status: 403,
    description: "Forbidden action",
  })
  @UseGuards(AuthGuard, RoleGuard)
  @Roles(Role.ADMIN, Role.USER)
  @ApiBearerAuth("access-token")
  async update(
    @Param("email") email: string,
    @Body() updateUserDto: UpdateUserDto,
    @Request() request: { user: { email: string; role: Role } },
  ): Promise<UserResponseDto> {
    return this.userService.update(email, updateUserDto, request.user);
  }

  @Patch(":email/archive")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Archive user" })
  @ApiResponse({
    status: 200,
    description: "User archived successfully",
  })
  @ApiResponse({
    status: 404,
    description: "User not found",
  })
  @UseGuards(AuthGuard, RoleGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth("access-token")
  async deactivate(@Param("email") email: string): Promise<UserResponseDto> {
    return this.userService.deactivate(email);
  }

  @Patch(":email/dearchive")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Dearchive user" })
  @ApiResponse({
    status: 200,
    description: "User archived successfully",
  })
  @ApiResponse({
    status: 404,
    description: "User not found",
  })
  @UseGuards(AuthGuard, RoleGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth("access-token")
  async activate(@Param("email") email: string): Promise<UserResponseDto> {
    return this.userService.activate(email);
  }

  @Delete("me")
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Delete the signed-in user's own account" })
  @ApiResponse({ status: 204, description: "Account deleted" })
  @ApiResponse({ status: 401, description: "Wrong password" })
  @ApiResponse({
    status: 403,
    description: "The last administrator cannot be deleted",
  })
  @UseGuards(AuthGuard, RoleGuard)
  @Roles(Role.ADMIN, Role.USER)
  @ApiBearerAuth("access-token")
  async removeSelf(
    @Body() body: DeleteAccountDto,
    @Request() request: { user: { email: string } },
  ): Promise<void> {
    return this.userService.deleteOwnAccount(request.user.email, body.password);
  }

  @Delete(":email")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Delete user" })
  @ApiResponse({
    status: 204,
    description: "User deleted successfully",
  })
  @ApiResponse({
    status: 404,
    description: "User not found",
  })
  @UseGuards(AuthGuard, RoleGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth("access-token")
  async remove(@Param("email") email: string): Promise<void> {
    return this.userService.remove(email);
  }
}
