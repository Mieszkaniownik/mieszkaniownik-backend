import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Validate,
} from "class-validator";

import { ApiPropertyOptional } from "@nestjs/swagger";

import {
  NicePasswordConstraint,
  USERNAME_MESSAGE,
  USERNAME_PATTERN,
} from "../../validators/password.validator";

export class UpdateUserDto {
  @Validate(NicePasswordConstraint)
  @IsString()
  @IsOptional()
  @MaxLength(72)
  @ApiPropertyOptional()
  password?: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  @ApiPropertyOptional({
    description: "Required when changing the password of your own account",
  })
  currentPassword?: string;

  @IsOptional()
  @IsString()
  @Matches(USERNAME_PATTERN, { message: USERNAME_MESSAGE })
  @ApiPropertyOptional()
  username?: string;
}
