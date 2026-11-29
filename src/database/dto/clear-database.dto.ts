import { IsIn, IsString } from "class-validator";

import { ApiProperty } from "@nestjs/swagger";

export class ClearDatabaseDto {
  @ApiProperty({
    example: "CLEAR",
    description: 'Type "CLEAR" to confirm the destructive operation',
  })
  @IsString()
  @IsIn(["CLEAR"], { message: 'confirm must be "CLEAR"' })
  confirm: string;
}
