import { hash } from "bcrypt";

import { ConflictException, UnauthorizedException } from "@nestjs/common";
import { ForbiddenException } from "@nestjs/common";
import type { JwtService } from "@nestjs/jwt";

import type { EmailService } from "../notification/services/email.service";
import type { UserService } from "../user/user.service";
import type { AuthTokenService } from "./auth-token.service";
import { AuthService } from "./auth.service";

function build(user: Record<string, unknown> | null) {
  const userService = {
    findOne: jest.fn().mockImplementation(async () => {
      await Promise.resolve();
      if (user === null) {
        throw new Error("nf");
      }
      return user;
    }),
    isUsernameTaken: jest.fn().mockResolvedValue(false),
    create: jest
      .fn()
      .mockResolvedValue({ id: 9, email: "n@x.pl", role: "USER" }),
    resetFailedLogins: jest.fn(),
    incrementFailedLogin: jest.fn().mockResolvedValue({ locked: false }),
  };
  const jwt = { sign: jest.fn().mockReturnValue("jwt") };
  const email = { sendEmail: jest.fn().mockResolvedValue(undefined) };
  const tokens = { issue: jest.fn().mockResolvedValue("tok") };
  const service = new AuthService(
    userService as unknown as UserService,
    jwt as unknown as JwtService,
    email as unknown as EmailService,
    tokens as unknown as AuthTokenService,
  );
  return { service, userService, jwt, email };
}

const base = {
  id: 1,
  email: "a@x.pl",
  role: "USER",
  active: true,
  emailVerified: true,
  tokenVersion: 3,
  lockedUntil: null,
};

describe("AuthService", () => {
  it("embeds tokenVersion in the JWT at login", async () => {
    const { service, jwt } = build({
      ...base,
      password: await hash("Haslo123!Haslo", 4),
    });
    await service.signIn("a@x.pl", "Haslo123!Haslo");
    expect(jwt.sign).toHaveBeenCalledWith(
      expect.objectContaining({ tv: 3, email: "a@x.pl" }),
    );
  });

  it("refuses login for an unverified email after a correct password", async () => {
    const { service } = build({
      ...base,
      emailVerified: false,
      password: await hash("pw", 4),
    });
    await expect(service.signIn("a@x.pl", "pw")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("still accepts short legacy passwords at login", async () => {
    const { service } = build({ ...base, password: await hash("short1", 4) });
    await expect(service.signIn("a@x.pl", "short1")).resolves.toEqual({
      token: "jwt",
    });
  });

  it("rejects a token whose version is stale", async () => {
    const { service } = build({ ...base, password: "x" });
    await expect(
      service.validateToken({ email: "a@x.pl", sub: "a@x.pl", tv: 2 }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      service.validateToken({ email: "a@x.pl", sub: "a@x.pl", tv: 3 }),
    ).resolves.toMatchObject({ email: "a@x.pl" });
  });

  it("register returns no token and answers identically for known emails", async () => {
    const known = build({ ...base, password: "x" });
    const fresh = build(null);
    const a = await known.service.signUp("a@x.pl", undefined, "Haslo123!Haslo");
    const b = await fresh.service.signUp("n@x.pl", undefined, "Haslo123!Haslo");
    expect(a).toEqual(b);
    expect(a).not.toHaveProperty("token");
    expect(known.userService.create).not.toHaveBeenCalled();
    expect(fresh.userService.create).toHaveBeenCalledTimes(1);
  });

  it("register reports a taken username with 409", async () => {
    const { service, userService } = build(null);
    userService.isUsernameTaken.mockResolvedValue(true);
    await expect(
      service.signUp("n@x.pl", "Jan", "Haslo123!Haslo"),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("resend only mails unverified active accounts", async () => {
    const verified = build({ ...base, password: "x" });
    await verified.service.resendVerification("a@x.pl");
    await new Promise((resolve) => setImmediate(resolve));
    expect(verified.email.sendEmail).not.toHaveBeenCalled();

    const pending = build({ ...base, emailVerified: false, password: "x" });
    await pending.service.resendVerification("a@x.pl");
    await new Promise((resolve) => setImmediate(resolve));
    expect(pending.email.sendEmail).toHaveBeenCalledTimes(1);
  });
});
