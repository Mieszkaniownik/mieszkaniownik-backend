import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

import { Role, User } from "../../generated/prisma/client";

export class UserResponseDto {
  @ApiProperty()
  id: number;

  @ApiProperty()
  email: string;

  @ApiProperty()
  role: Role;

  @ApiPropertyOptional()
  username?: string | null;

  @ApiProperty()
  active: boolean;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}

export function userToMetadata(user: User): UserResponseDto {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    username: user.username,
    active: user.active,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
