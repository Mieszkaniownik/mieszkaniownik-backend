import { IsEnum, IsIn } from "class-validator";

import { ApiProperty } from "@nestjs/swagger";

import { Role } from "../../generated/prisma/client";

export class UpdateUserRoleDto {
  @ApiProperty({ enum: [Role.ADMIN, Role.USER] })
  @IsEnum(Role)
  @IsIn([Role.ADMIN, Role.USER])
  role: Role;
}
