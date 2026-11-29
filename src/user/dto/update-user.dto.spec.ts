import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import "reflect-metadata";

import { UpdateUserDto } from "./update-user.dto";

describe("UpdateUserDto", () => {
  it("strips privileged fields when whitelist validation runs", async () => {
    const dto = plainToInstance(UpdateUserDto, {
      username: "jan",
      role: "ADMIN",
      active: false,
      email: "attacker@example.com",
      googleId: "attacker-google",
      discordId: "attacker-discord",
    });

    await validate(dto, { whitelist: true });

    expect(dto).toHaveProperty("username", "jan");
    expect(dto).not.toHaveProperty("role");
    expect(dto).not.toHaveProperty("active");
    expect(dto).not.toHaveProperty("email");
    expect(dto).not.toHaveProperty("googleId");
    expect(dto).not.toHaveProperty("discordId");
  });
});
