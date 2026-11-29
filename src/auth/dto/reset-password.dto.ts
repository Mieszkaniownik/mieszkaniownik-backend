import { IsNotEmpty, IsString, MaxLength, Validate } from "class-validator";

import { ApiProperty } from "@nestjs/swagger";

import { NicePasswordConstraint } from "../../validators/password.validator";

export class ResetPasswordDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  token: string;

  @ApiProperty()
  @Validate(NicePasswordConstraint)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  password: string;
}
