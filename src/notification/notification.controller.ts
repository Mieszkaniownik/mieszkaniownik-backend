import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Request,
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
import { CreateNotificationDto } from "./dto/create-notification.dto";
import { NotificationService } from "./notification.service";

@ApiTags("notifications")
@ApiBearerAuth("access-token")
@Controller("notifications")
@UseGuards(AuthGuard)
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @Post()
  @UseGuards(RoleGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: "Create a new notification",
  })
  @ApiResponse({
    status: 201,
    description: "Notification created successfully",
  })
  @ApiResponse({
    status: 400,
    description: "Invalid data or validation failed",
  })
  async create(@Body() createNotificationDto: CreateNotificationDto) {
    return this.notificationService.create(createNotificationDto);
  }

  @Get()
  @UseGuards(RoleGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: "Get all notifications",
  })
  @ApiResponse({
    status: 200,
    description: "Retrieved all notifications successfully",
  })
  async findAll() {
    return this.notificationService.findAll();
  }

  @Get("my")
  @ApiOperation({
    summary: "Get current user's notifications",
  })
  @ApiResponse({
    status: 200,
    description: "Retrieved user notifications successfully",
  })
  @ApiResponse({
    status: 401,
    description: "Unauthorized",
  })
  async findMy(@Request() request: UserRequest) {
    return this.notificationService.findByUser(request.user.id);
  }

  @Get("stats")
  @UseGuards(RoleGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: "Get notification statistics",
  })
  @ApiResponse({
    status: 200,
    description: "Retrieved notification statistics successfully",
  })
  async getStats() {
    return this.notificationService.getStats();
  }

  @Get(":id")
  @UseGuards(RoleGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: "Get a specific notification by ID",
  })
  @ApiResponse({
    status: 200,
    description: "Retrieved notification successfully",
  })
  @ApiResponse({
    status: 404,
    description: "Notification not found",
  })
  async findOne(@Param("id", ParseIntPipe) id: number) {
    return this.notificationService.findOne(id);
  }

  @Delete(":id")
  @UseGuards(RoleGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: "Delete a notification",
  })
  @ApiResponse({
    status: 200,
    description: "Notification deleted successfully",
  })
  @ApiResponse({
    status: 404,
    description: "Notification not found",
  })
  async remove(@Param("id", ParseIntPipe) id: number) {
    return this.notificationService.remove(id);
  }

  @Post(":id/retry")
  @UseGuards(RoleGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: "Retry a failed notification",
  })
  @ApiResponse({
    status: 200,
    description: "Notification retry initiated successfully",
  })
  @ApiResponse({
    status: 404,
    description: "Notification not found",
  })
  async retry(@Param("id", ParseIntPipe) id: number) {
    return this.notificationService.retryFailed(id);
  }

  @Post("cleanup")
  @UseGuards(RoleGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: "Cleanup old notifications",
  })
  @ApiResponse({
    status: 200,
    description: "Cleanup completed successfully",
  })
  async cleanup(@Query("days", ParseIntPipe) days = 30) {
    return this.notificationService.cleanup(days);
  }
}
