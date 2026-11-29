import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";

import { getJwtExpiresIn, getJwtSecret } from "../auth/jwt.config";

@Module({
  imports: [
    JwtModule.register({
      secret: getJwtSecret(),
      signOptions: { expiresIn: getJwtExpiresIn() },
    }),
  ],
  exports: [JwtModule],
})
export class CoreModule {}
