import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";

import { AdminModule } from "./admin/admin.module";
import { AlertModule } from "./alert/alert.module";
import { AnalyseModule } from "./analyse/analyse.module";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";
import { AuthModule } from "./auth/auth.module";
import { CoreModule } from "./core/core.module";
import { DatabaseModule } from "./database/database.module";
import { HeatmapModule } from "./heatmap/heatmap.module";
import { MatchModule } from "./match/match.module";
import { NotificationModule } from "./notification/notification.module";
import { OfferModule } from "./offer/offer.module";
import { ScraperModule } from "./scraper/scraper.module";
import { UserModule } from "./user/user.module";

@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        ttl: Number.parseInt(process.env.RATE_LIMIT_TTL ?? "60", 10),
        limit: Number.parseInt(process.env.RATE_LIMIT_MAX ?? "100", 10),
      },
    ]),
    BullModule.forRoot({
      connection: {
        host: process.env.REDIS_HOST ?? "localhost",
        port: Number.parseInt(process.env.REDIS_PORT ?? "6379", 10),
        password: process.env.REDIS_PASSWORD,
      },
    }),
    CoreModule,
    DatabaseModule,
    AdminModule,
    UserModule,
    AuthModule,
    ScraperModule,
    AlertModule,
    AnalyseModule,
    MatchModule,
    NotificationModule,
    HeatmapModule,
    OfferModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
