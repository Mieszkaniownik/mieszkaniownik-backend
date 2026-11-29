import { IsEnum, IsOptional } from "class-validator";

import { OmitType, PartialType } from "@nestjs/mapped-types";

import { AlertStatus } from "../../generated/prisma/client";
import { CreateAlertDto } from "./create-alert.dto";

export class UpdateAlertDto extends PartialType(
  OmitType(CreateAlertDto, ["userId"] as const),
) {
  @IsOptional()
  @IsEnum(AlertStatus)
  status?: AlertStatus;
}
