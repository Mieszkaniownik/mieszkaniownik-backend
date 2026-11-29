import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Header,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";

import { AuthGuard } from "../auth/auth.guard";
import { Roles } from "../auth/roles/role.decorator";
import { RoleGuard } from "../auth/roles/role.guard";
import { Role } from "../generated/prisma/client";
import { CreateOfferDto } from "./dto/create-offer.dto";
import { UpdateOfferDto } from "./dto/update-offer.dto";
import { OfferService } from "./offer.service";

@ApiTags("offers")
@Controller("offers")
export class OfferController {
  constructor(private readonly offerService: OfferService) {}

  @Post()
  @UseGuards(AuthGuard, RoleGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: "Create a new offer" })
  @ApiResponse({ status: 201, description: "Offer created successfully" })
  @ApiResponse({
    status: 409,
    description: "Offer with this link already exists",
  })
  async create(@Body() createOfferDto: CreateOfferDto) {
    return this.offerService.create(createOfferDto);
  }

  @Get()
  @Header("Cache-Control", "public, max-age=60")
  @ApiOperation({ summary: "Get offers, paginated (default 20, max 100)" })
  @ApiResponse({ status: 200, description: "Returns a page of offers" })
  async findAll(@Query("page") page?: string, @Query("limit") limit?: string) {
    return this.offerService.findAll(
      Number.parseInt(page ?? "1", 10) || 1,
      Number.parseInt(limit ?? "20", 10) || 20,
    );
  }

  @Get("locations")
  @ApiOperation({
    summary: "Cities and districts that have offers, for the alert form",
  })
  @ApiResponse({ status: 200, description: "Returns the location list" })
  async getLocations() {
    return this.offerService.getLocations();
  }

  @Get("statistics")
  @ApiOperation({ summary: "Get offer statistics" })
  @ApiResponse({ status: 200, description: "Returns offer statistics" })
  async getStatistics() {
    return this.offerService.getStatistics();
  }

  @Get(":id")
  @ApiOperation({ summary: "Get a single offer by ID" })
  @ApiResponse({ status: 200, description: "Returns the offer" })
  @ApiResponse({ status: 404, description: "Offer not found" })
  async findOne(@Param("id", ParseIntPipe) id: number) {
    return this.offerService.findOne(id);
  }

  @Patch(":id")
  @UseGuards(AuthGuard, RoleGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: "Update an offer" })
  @ApiResponse({ status: 200, description: "Offer updated successfully" })
  @ApiResponse({ status: 404, description: "Offer not found" })
  async update(
    @Param("id", ParseIntPipe) id: number,
    @Body() updateOfferDto: UpdateOfferDto,
  ) {
    return this.offerService.update(id, updateOfferDto);
  }

  @Delete(":id")
  @UseGuards(AuthGuard, RoleGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: "Delete an offer" })
  @ApiResponse({ status: 200, description: "Offer deleted successfully" })
  @ApiResponse({ status: 404, description: "Offer not found" })
  async remove(@Param("id", ParseIntPipe) id: number) {
    return this.offerService.remove(id);
  }

  @Patch(":id/unavailable")
  @UseGuards(AuthGuard, RoleGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: "Mark an offer as unavailable" })
  @ApiResponse({ status: 200, description: "Offer marked as unavailable" })
  @ApiResponse({ status: 404, description: "Offer not found" })
  async markUnavailable(@Param("id", ParseIntPipe) id: number) {
    return this.offerService.markAsUnavailable(id);
  }

  @Delete("expired/cleanup")
  @UseGuards(AuthGuard, RoleGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: "Delete expired offers" })
  @ApiResponse({ status: 200, description: "Expired offers deleted" })
  async deleteExpired() {
    return this.offerService.deleteExpiredOffers();
  }
}
