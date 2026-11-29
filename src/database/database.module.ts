import { Module, forwardRef } from "@nestjs/common";

import { AuthGuard } from "../auth/auth.guard";
import { RoleGuard } from "../auth/roles/role.guard";
import { CoreModule } from "../core/core.module";
import { UserModule } from "../user/user.module";
import { AdminAuditService } from "./admin-audit.service";
import { DatabaseController } from "./database.controller";
import { DatabaseService } from "./database.service";

@Module({
  providers: [DatabaseService, AdminAuditService, AuthGuard, RoleGuard],
  controllers: [DatabaseController],
  exports: [DatabaseService, AdminAuditService],
  imports: [forwardRef(() => UserModule), CoreModule],
})
export class DatabaseModule {}
