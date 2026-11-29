import { Module } from "@nestjs/common";

import { DatabaseModule } from "../database/database.module";
import { NotificationModule } from "../notification/notification.module";
import { ScraperModule } from "../scraper/scraper.module";
import { AdminController } from "./admin.controller";
import { AdminService } from "./admin.service";

@Module({
  imports: [DatabaseModule, ScraperModule, NotificationModule],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
