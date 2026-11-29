import type { Request, Response } from "express";

import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";

import { RegisterDto } from "../user/dto/register.dto";
import { UserResponseDto } from "../user/dto/user-response.dto";
import { AuthGuard as JwtAuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { ForgotPasswordDto } from "./dto/forgot-password.dto";
import { LoginDto } from "./dto/login.dto";
import { OAuthExchangeDto } from "./dto/oauth-exchange.dto";
import { ResendVerificationDto } from "./dto/resend-verification.dto";
import { ResetPasswordDto } from "./dto/reset-password.dto";
import { ResponseDto } from "./dto/response.dto";
import { VerifyEmailDto } from "./dto/verify-email.dto";
import {
  DiscordCallbackGuard,
  GoogleCallbackGuard,
} from "./oauth-callback.guard";
import { OAuthExchangeService } from "./oauth-exchange.service";

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly oauthExchange: OAuthExchangeService,
  ) {}

  @Post("login")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: "Log in with an existing account",
  })
  @ApiResponse({
    status: 200,
    description: "Logged in successfully",
  })
  @ApiResponse({
    status: 401,
    description: "Invalid credentials or account deactivated",
  })
  async signIn(
    @Body() loginDto: LoginDto,
    @Req() request: Request,
  ): Promise<ResponseDto> {
    return this.authService.signIn(
      loginDto.email,
      loginDto.password,
      request.ip,
    );
  }

  @Post("register")
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @ApiOperation({
    summary: "Create a new account",
  })
  @ApiResponse({
    status: 201,
    description:
      "Verification email sent (same response whether or not the email is already registered)",
  })
  @ApiResponse({
    status: 400,
    description: "Invalid data or validation failed",
  })
  @ApiResponse({
    status: 409,
    description: "Username already taken",
  })
  async signUp(@Body() registerDto: RegisterDto): Promise<{ message: string }> {
    return this.authService.signUp(
      registerDto.email,
      registerDto.username,
      registerDto.password,
    );
  }

  @Get("me")
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth("access-token")
  @ApiOperation({
    summary: "Get current user information",
  })
  @ApiResponse({
    status: 200,
    description: "User information retrieved successfully",
  })
  @ApiResponse({
    status: 401,
    description: "Unauthorized - invalid or missing token",
  })
  async getCurrentUser(
    @Req() request: Request & { user: { email: string } },
  ): Promise<UserResponseDto> {
    return this.authService.validateToken({
      email: request.user.email,
      sub: request.user.email,
    });
  }

  @Get("google/available")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Check if Google OAuth is available",
  })
  @ApiResponse({
    status: 200,
    description: "Google OAuth availability status",
  })
  googleAvailable() {
    const isAvailable =
      process.env.GOOGLE_CLIENT_ID !== undefined &&
      process.env.GOOGLE_CLIENT_ID !== "" &&
      process.env.GOOGLE_CLIENT_ID !== "disabled" &&
      process.env.GOOGLE_CLIENT_SECRET !== undefined &&
      process.env.GOOGLE_CLIENT_SECRET !== "" &&
      process.env.GOOGLE_CLIENT_SECRET !== "disabled";
    return { available: isAvailable };
  }

  @Get("google")
  @UseGuards(AuthGuard("google"))
  @ApiOperation({
    summary: "Initiate Google OAuth login",
  })
  @ApiResponse({
    status: 302,
    description: "Redirects to Google OAuth",
  })
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  async googleAuth() {}

  @Get("google/callback")
  @UseGuards(GoogleCallbackGuard)
  @ApiOperation({
    summary: "Handle Google OAuth callback",
  })
  @ApiResponse({
    status: 302,
    description: "Redirects to frontend with token or error",
  })
  async googleAuthRedirect(
    @Req() request: Request & { user: unknown },
    @Res() response: Response,
  ) {
    try {
      const googleUser = request.user as {
        googleId: string;
        email: string;
        picture?: string;
      };

      const result = await this.authService.googleLogin(googleUser);

      const frontendUrl = process.env.FRONTEND_URL ?? "http://localhost:5173";
      const code = await this.oauthExchange.createCode(result.token);
      response.redirect(
        `${frontendUrl}/auth/callback?code=${encodeURIComponent(code)}`,
      );
    } catch (error) {
      console.error("Google auth error:", error);
      const frontendUrl = process.env.FRONTEND_URL ?? "http://localhost:5173";
      response.redirect(`${frontendUrl}/login?error=oauth_failed`);
    }
  }

  @Get("discord/available")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Check if Discord OAuth is available",
  })
  @ApiResponse({
    status: 200,
    description: "Discord OAuth availability status",
  })
  discordAvailable() {
    const isAvailable =
      process.env.DISCORD_CLIENT_ID !== undefined &&
      process.env.DISCORD_CLIENT_ID !== "" &&
      process.env.DISCORD_CLIENT_ID !== "disabled" &&
      process.env.DISCORD_CLIENT_SECRET !== undefined &&
      process.env.DISCORD_CLIENT_SECRET !== "" &&
      process.env.DISCORD_CLIENT_SECRET !== "disabled";
    return { available: isAvailable };
  }

  @Get("discord")
  @UseGuards(AuthGuard("discord"))
  @ApiOperation({
    summary: "Initiate Discord OAuth login",
  })
  @ApiResponse({
    status: 302,
    description: "Redirects to Discord OAuth",
  })
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  async discordAuth() {}

  @Get("discord/callback")
  @UseGuards(DiscordCallbackGuard)
  @ApiOperation({
    summary: "Handle Discord OAuth callback",
  })
  @ApiResponse({
    status: 302,
    description: "Redirects to frontend with token or error",
  })
  async discordAuthRedirect(
    @Req() request: Request & { user: unknown },
    @Res() response: Response,
  ) {
    try {
      const discordUser = request.user as {
        discordId: string;
        email: string;
        username?: string;
        avatar?: string;
      };

      const result = await this.authService.discordLogin(discordUser);

      const frontendUrl = process.env.FRONTEND_URL ?? "http://localhost:5173";
      const code = await this.oauthExchange.createCode(result.token);
      response.redirect(
        `${frontendUrl}/auth/callback?code=${encodeURIComponent(code)}`,
      );
    } catch (error) {
      console.error("Discord auth error:", error);
      const frontendUrl = process.env.FRONTEND_URL ?? "http://localhost:5173";
      response.redirect(`${frontendUrl}/login?error=oauth_failed`);
    }
  }

  @Post("oauth/exchange")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Exchange a one-time OAuth code for a JWT",
  })
  @ApiResponse({
    status: 200,
    description: "Token issued successfully",
  })
  @ApiResponse({
    status: 401,
    description: "Invalid or expired code",
  })
  async exchangeOAuthCode(@Body() dto: OAuthExchangeDto): Promise<ResponseDto> {
    const token = await this.oauthExchange.consumeCode(dto.code);
    if (token === null) {
      throw new UnauthorizedException("Invalid or expired OAuth code");
    }
    return { token };
  }

  @Post("verify-email")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Verify an account email address" })
  @ApiResponse({ status: 200, description: "Email verified" })
  @ApiResponse({ status: 401, description: "Invalid or expired token" })
  async verifyEmail(@Body() dto: VerifyEmailDto): Promise<{ message: string }> {
    return this.authService.verifyEmail(dto.token);
  }

  @Post("resend-verification")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @ApiOperation({ summary: "Resend the email verification link" })
  @ApiResponse({ status: 200, description: "Sent if applicable" })
  async resendVerification(
    @Body() dto: ResendVerificationDto,
  ): Promise<{ message: string }> {
    return this.authService.resendVerification(dto.email);
  }

  @Post("forgot-password")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Request a password reset link" })
  @ApiResponse({
    status: 200,
    description: "Reset link sent if account exists",
  })
  async forgotPassword(
    @Body() dto: ForgotPasswordDto,
  ): Promise<{ message: string }> {
    return this.authService.forgotPassword(dto.email);
  }

  @Post("reset-password")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Reset a password using a one-time token" })
  @ApiResponse({ status: 200, description: "Password reset" })
  @ApiResponse({ status: 401, description: "Invalid or expired token" })
  async resetPassword(
    @Body() dto: ResetPasswordDto,
  ): Promise<{ message: string }> {
    return this.authService.resetPassword(dto.token, dto.password);
  }
}
