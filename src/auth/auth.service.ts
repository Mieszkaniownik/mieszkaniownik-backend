import { compare, hash, hashSync } from "bcrypt";
import { randomUUID } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";

import { AuthTokenType, User } from "../generated/prisma/client";
import { EmailService } from "../notification/services/email.service";
import { RegisterDto } from "../user/dto/register.dto";
import { UserResponseDto, userToMetadata } from "../user/dto/user-response.dto";
import { UserService } from "../user/user.service";
import { AuthTokenService } from "./auth-token.service";
import { DiscordUser } from "./dto/discord-user.interface";
import { GoogleUser } from "./dto/google-user.interface";
import { ResponseDto } from "./dto/response.dto";

const DUMMY_PASSWORD_HASH = hashSync(randomUUID(), 10);

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly userService: UserService,
    private readonly jwtService: JwtService,
    private readonly emailService: EmailService,
    private readonly authTokenService: AuthTokenService,
  ) {}

  private signToken(user: {
    email: string;
    role: string;
    tokenVersion: number;
  }): string {
    return this.jwtService.sign({
      email: user.email,
      sub: user.email,
      role: user.role,
      tv: user.tokenVersion,
    });
  }

  private async claimIfUnverified(user: User): Promise<User> {
    if (user.emailVerified) {
      return user;
    }
    await this.userService.claimUnverifiedAccount(user.id);
    const claimed = await this.userService.findOne(user.email);
    if (claimed === null) {
      throw new UnauthorizedException("User not found");
    }
    return claimed;
  }

  private logAuthFailure(reason: string, email: string, ip?: string): void {
    const atIndex = email.indexOf("@");
    const masked =
      atIndex > 0
        ? `${email.slice(0, 3)}***${email.slice(atIndex)}`
        : `${email.slice(0, 3)}***`;
    this.logger.warn(
      `Login failed (${reason}) for ${masked} from ${ip ?? "unknown"}`,
    );
  }

  async validateToken(payload: {
    email: string;
    sub: string;
    tv?: number;
  }): Promise<UserResponseDto> {
    try {
      const user = await this.userService.findOne(payload.email);
      if (user === null || (payload.tv ?? 0) !== user.tokenVersion) {
        throw new UnauthorizedException("Token revoked");
      }
      return userToMetadata(user);
    } catch {
      throw new UnauthorizedException("Invalid token: user not found");
    }
  }

  async signIn(
    email: string,
    password: string,
    ip?: string,
  ): Promise<ResponseDto> {
    const user = await this.userService.findOne(email).catch(() => null);
    if (user === null) {
      await compare(password, DUMMY_PASSWORD_HASH).catch(() => false);
      this.logAuthFailure("unknown_email", email, ip);
      throw new UnauthorizedException();
    }
    if (!user.active) {
      this.logAuthFailure("inactive", email, ip);
      throw new UnauthorizedException();
    }
    if (user.lockedUntil !== null && user.lockedUntil > new Date()) {
      this.logAuthFailure("locked", email, ip);
      throw new UnauthorizedException(
        "Account temporarily locked. Try again later.",
      );
    }

    let passwordMatches = false;
    try {
      passwordMatches =
        user.password !== null && user.password !== ""
          ? await compare(password, user.password)
          : false;
    } catch {
      passwordMatches = false;
    }

    if (!passwordMatches) {
      const { locked } = await this.userService.incrementFailedLogin(email);
      this.logAuthFailure(
        locked ? "wrong_password_locked" : "wrong_password",
        email,
        ip,
      );
      throw new UnauthorizedException();
    }

    if (!user.emailVerified) {
      this.logAuthFailure("unverified", email, ip);
      throw new ForbiddenException(
        "Email address not verified. Check your inbox or request a new link.",
      );
    }

    await this.userService.resetFailedLogins(email);
    return { token: this.signToken(user) };
  }

  async signUp(
    email: string,
    username: string | undefined,
    password: string | undefined,
  ): Promise<{ message: string }> {
    if (password === undefined || password === "") {
      throw new BadRequestException("Password is required");
    }
    const response = {
      message:
        "If this address can be registered, a verification email has been sent.",
    };

    if (
      username !== undefined &&
      (await this.userService.isUsernameTaken(username))
    ) {
      throw new ConflictException("Username is already taken");
    }

    const existing = await this.userService.findOne(email).catch(() => null);
    if (existing !== null) {
      await hash(password, 10);
      return response;
    }

    try {
      const registerDto: RegisterDto = { email, password, username };
      const user = await this.userService.create(registerDto);
      void this.sendVerificationEmail(user.id, user.email).catch(
        (error: unknown) => {
          this.logger.error("Failed to send verification email", error);
        },
      );
    } catch (error) {
      if (error instanceof ConflictException) {
        throw error;
      }
      const code = (error as { code?: string }).code;
      if (code !== "P2002") {
        throw error;
      }
    }
    return response;
  }

  async resendVerification(email: string): Promise<{ message: string }> {
    const user = await this.userService.findOne(email).catch(() => null);
    if (user?.active === true && !user.emailVerified) {
      void this.sendVerificationEmail(user.id, user.email).catch(
        (error: unknown) => {
          this.logger.error("Failed to send verification email", error);
        },
      );
    }
    return {
      message: "If the address is awaiting verification, a new link was sent.",
    };
  }

  async verifyEmail(token: string): Promise<{ message: string }> {
    const userId = await this.authTokenService.consume(
      AuthTokenType.EMAIL_VERIFICATION,
      token,
    );
    if (userId === null) {
      throw new UnauthorizedException("Invalid or expired verification link");
    }
    await this.userService.markEmailVerified(userId);
    return { message: "Email verified successfully" };
  }

  async forgotPassword(email: string): Promise<{ message: string }> {
    const user = await this.userService.findOne(email).catch(() => null);

    if (user?.active === true) {
      void this.sendPasswordResetEmail(user.id, user.email).catch(
        (error: unknown) => {
          this.logger.error("Failed to send password reset email", error);
        },
      );
    }

    return {
      message: "If the email exists, a reset link has been sent.",
    };
  }

  async resetPassword(
    token: string,
    newPassword: string,
  ): Promise<{ message: string }> {
    const userId = await this.authTokenService.consume(
      AuthTokenType.PASSWORD_RESET,
      token,
    );
    if (userId === null) {
      throw new UnauthorizedException("Invalid or expired reset link");
    }

    const hashedPassword = await hash(newPassword, 10);
    await this.userService.setPassword(userId, hashedPassword);

    return { message: "Password has been reset." };
  }

  private async sendVerificationEmail(
    userId: number,
    email: string,
  ): Promise<void> {
    const token = await this.authTokenService.issue(
      AuthTokenType.EMAIL_VERIFICATION,
      userId,
    );
    const frontendUrl = process.env.FRONTEND_URL ?? "http://localhost:5173";
    const link = `${frontendUrl}/verify-email?token=${encodeURIComponent(token)}`;
    await this.emailService.sendEmail(
      email,
      "Verify your Mieszkaniownik account",
      `<p>Please verify your account by clicking the link below:</p><p><a href="${link}">${link}</a></p>`,
    );
  }

  private async sendPasswordResetEmail(
    userId: number,
    email: string,
  ): Promise<void> {
    const token = await this.authTokenService.issue(
      AuthTokenType.PASSWORD_RESET,
      userId,
    );
    const frontendUrl = process.env.FRONTEND_URL ?? "http://localhost:5173";
    const link = `${frontendUrl}/reset-password?token=${encodeURIComponent(token)}`;
    await this.emailService.sendEmail(
      email,
      "Reset your Mieszkaniownik password",
      `<p>Reset your password by clicking the link below:</p><p><a href="${link}">${link}</a></p>`,
    );
  }

  async googleLogin(googleUser: GoogleUser): Promise<ResponseDto> {
    try {
      const user = await this.userService
        .findOne(googleUser.email)
        .catch(() => null);

      if (user === null) {
        const registerDto: RegisterDto = {
          email: googleUser.email,
          googleId: googleUser.googleId,
          password: "",
        };

        const newUser = await this.userService.createGoogleUser(registerDto);
        return { token: this.signToken({ ...newUser, tokenVersion: 0 }) };
      }

      if (user.googleId === null || user.googleId === "") {
        await this.userService.updateGoogleId(user.email, googleUser.googleId);
      }

      if (!user.active) {
        throw new UnauthorizedException("User account is disabled");
      }

      const current = await this.claimIfUnverified(user);
      return { token: this.signToken(current) };
    } catch (error) {
      if (
        error instanceof ConflictException ||
        error instanceof UnauthorizedException
      ) {
        throw error;
      }
      console.error("Google authentication error:", error);
      throw new UnauthorizedException("Google authentication failed");
    }
  }

  async discordLogin(discordUser: DiscordUser): Promise<ResponseDto> {
    try {
      const user = await this.userService
        .findOne(discordUser.email)
        .catch(() => null);

      if (user === null) {
        const registerDto: RegisterDto = {
          email: discordUser.email,
          username: discordUser.username,
          discordId: discordUser.discordId,
          password: "",
        };

        const newUser = await this.userService.createDiscordUser(registerDto);
        return { token: this.signToken({ ...newUser, tokenVersion: 0 }) };
      }

      if (user.discordId === null || user.discordId === "") {
        await this.userService.updateDiscordId(
          user.email,
          discordUser.discordId,
        );
      }

      if (!user.active) {
        throw new UnauthorizedException("User account is disabled");
      }

      const current = await this.claimIfUnverified(user);
      return { token: this.signToken(current) };
    } catch (error) {
      if (
        error instanceof ConflictException ||
        error instanceof UnauthorizedException
      ) {
        throw error;
      }
      console.error("Discord authentication error:", error);
      throw new UnauthorizedException("Discord authentication failed");
    }
  }
}
