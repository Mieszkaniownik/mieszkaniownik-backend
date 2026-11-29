import { IsEnum, IsInt, IsNotEmpty, IsString } from "class-validator";

import { ApiProperty } from "@nestjs/swagger";

import { NotificationMethod } from "../../generated/prisma/client";

export class CreateNotificationDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  title: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  message: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  type: string;

  @ApiProperty()
  @IsEnum(NotificationMethod)
  method: NotificationMethod;

  @ApiProperty()
  @IsInt()
  userId: number;

  @ApiProperty()
  @IsInt()
  alertId: number;
}
