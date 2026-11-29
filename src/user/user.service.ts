import { compare, hash } from "bcrypt";
import { randomBytes } from "node:crypto";

import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";

import { DatabaseService } from "../database/database.service";
import { Prisma, Role, User } from "../generated/prisma/client";
import { RegisterDto } from "./dto/register.dto";
import { UpdateUserDto } from "./dto/update-user.dto";
import { UserResponseDto, userToMetadata } from "./dto/user-response.dto";

@Injectable()
export class UserService {
  private readonly logger = new Logger(UserService.name);

  constructor(private database: DatabaseService) {}

  async isUsernameTaken(
    username: string,
    exceptUserId?: number,
  ): Promise<boolean> {
    const found = await this.database.user.findFirst({
      where: {
        username: { equals: username, mode: "insensitive" },
        ...(exceptUserId === undefined ? {} : { NOT: { id: exceptUserId } }),
      },
      select: { id: true },
    });
    return found !== null;
  }

  private static isUniqueViolation(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    );
  }

  async create(
    registerDto: RegisterDto,
    options: { verified?: boolean; suffixTakenUsername?: boolean } = {},
  ): Promise<UserResponseDto> {
    const hashedPassword = registerDto.password
      ? await hash(registerDto.password, 10)
      : undefined;

    let username = registerDto.username;
    if (username !== undefined && (await this.isUsernameTaken(username))) {
      if (options.suffixTakenUsername !== true) {
        throw new ConflictException("Username is already taken");
      }
      username = `${username.slice(0, 24)}_${randomBytes(3).toString("hex")}`;
    }

    try {
      const user = await this.database.user.create({
        data: {
          email: registerDto.email.trim().toLowerCase(),
          password: hashedPassword,
          username,
          role: Role.USER,
          googleId: registerDto.googleId,
          discordId: registerDto.discordId,
          emailVerified: options.verified === true,
        },
      });
      return userToMetadata(user);
    } catch (error) {
      if (
        UserService.isUniqueViolation(error) &&
        username !== undefined &&
        (await this.isUsernameTaken(username))
      ) {
        throw new ConflictException("Username is already taken");
      }
      throw error;
    }
  }

  async createGoogleUser(registerDto: RegisterDto): Promise<UserResponseDto> {
    return this.create(registerDto, { verified: true });
  }

  async createDiscordUser(registerDto: RegisterDto): Promise<UserResponseDto> {
    return this.create(registerDto, {
      verified: true,
      suffixTakenUsername: true,
    });
  }

  async updateGoogleId(
    email: string,
    googleId: string,
  ): Promise<UserResponseDto> {
    const user = await this.database.user.update({
      where: { email },
      data: { googleId },
    });
    return userToMetadata(user);
  }

  async updateDiscordId(
    email: string,
    discordId: string,
  ): Promise<UserResponseDto> {
    const user = await this.database.user.update({
      where: { email },
      data: { discordId },
    });
    return userToMetadata(user);
  }

  async findByGoogleId(googleId: string): Promise<User | null> {
    return this.database.user.findUnique({
      where: { googleId },
    });
  }

  async findByDiscordId(discordId: string): Promise<User | null> {
    return this.database.user.findUnique({
      where: { discordId },
    });
  }

  async findAll(): Promise<UserResponseDto[]> {
    const users = await this.database.user.findMany({
      where: { active: true },
    });
    return users.map((user) => userToMetadata(user));
  }

  async findOne(email: string): Promise<User | null> {
    const user = await this.database.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });
    if (user == null) {
      throw new NotFoundException(`User ${email} not found`);
    }
    return user;
  }

  async findOneMetadata(email: string): Promise<UserResponseDto> {
    const user = await this.database.user.findUnique({
      where: { email },
    });
    if (user == null) {
      throw new NotFoundException(`User ${email} not found`);
    }
    return userToMetadata(user);
  }

  async update(
    email: string,
    updateUserDto: UpdateUserDto,
    currentUser: { email: string; role: Role },
  ): Promise<UserResponseDto> {
    const existingUser = await this.database.user.findUnique({
      where: { email },
    });
    if (existingUser == null) {
      throw new NotFoundException(`User ${email} not found`);
    }
    const isAdmin = currentUser.role === Role.ADMIN;
    if (!isAdmin && currentUser.email !== email) {
      throw new ForbiddenException(
        "Admin rights required to update other users.",
      );
    }
    const updateData: {
      password?: string;
      username?: string;
      tokenVersion?: { increment: number };
    } = {};

    if (updateUserDto.username !== undefined) {
      if (await this.isUsernameTaken(updateUserDto.username, existingUser.id)) {
        throw new ConflictException("Username is already taken");
      }
      updateData.username = updateUserDto.username;
    }
    if (updateUserDto.password !== undefined && updateUserDto.password !== "") {
      const hasPassword =
        existingUser.password !== null && existingUser.password !== "";
      if (currentUser.email === email && hasPassword) {
        const current = updateUserDto.currentPassword;
        const ok =
          current !== undefined &&
          current !== "" &&
          (await compare(current, existingUser.password as string));
        if (!ok) {
          throw new UnauthorizedException("Current password is incorrect");
        }
      }
      updateData.password = await hash(updateUserDto.password, 10);
      updateData.tokenVersion = { increment: 1 };
    }
    try {
      const user = await this.database.user.update({
        where: { email },
        data: updateData,
      });
      return userToMetadata(user);
    } catch (error) {
      if (UserService.isUniqueViolation(error)) {
        throw new ConflictException("Username is already taken");
      }
      throw error;
    }
  }

  async activate(email: string): Promise<UserResponseDto> {
    const existingUser = await this.database.user.findUnique({
      where: { email },
    });
    if (existingUser === null) {
      throw new NotFoundException(`User ${email} not found`);
    }
    const user = await this.database.user.update({
      where: { email },
      data: { active: true },
    });
    return userToMetadata(user);
  }

  async deactivate(email: string): Promise<UserResponseDto> {
    const existingUser = await this.database.user.findUnique({
      where: { email },
    });
    if (existingUser == null) {
      throw new NotFoundException(`User ${email} not found`);
    }
    const user = await this.database.user.update({
      where: { email },
      data: { active: false },
    });
    return userToMetadata(user);
  }

  async remove(email: string): Promise<void> {
    const existingUser = await this.database.user.findUnique({
      where: { email },
    });
    if (existingUser === null) {
      throw new NotFoundException(`User ${email} not found`);
    }
    await this.database.user.delete({
      where: { email },
    });
  }

  async deleteOwnAccount(email: string, password?: string): Promise<void> {
    const user = await this.database.user.findUnique({ where: { email } });
    if (user === null) {
      throw new NotFoundException("User not found");
    }

    if (user.password !== null && user.password !== "") {
      const matches =
        password !== undefined && (await compare(password, user.password));
      if (!matches) {
        throw new UnauthorizedException("Password is incorrect");
      }
    }

    if (user.role === Role.ADMIN) {
      const otherAdmins = await this.database.user.count({
        where: { role: Role.ADMIN, active: true, NOT: { id: user.id } },
      });
      if (otherAdmins === 0) {
        throw new ForbiddenException(
          "The last administrator cannot delete their own account.",
        );
      }
    }

    await this.database.user.delete({ where: { id: user.id } });
    this.logger.log(`Account ${String(user.id)} deleted by its owner`);
  }

  async incrementFailedLogin(
    email: string,
  ): Promise<{ locked: boolean; attempts: number }> {
    const user = await this.database.user.findUnique({ where: { email } });
    if (user === null) {
      return { locked: false, attempts: 0 };
    }

    const maxAttempts = Number.parseInt(
      process.env.LOGIN_MAX_ATTEMPTS ?? "5",
      10,
    );
    const lockMs = Number.parseInt(process.env.LOGIN_LOCK_MS ?? "900000", 10);
    const attempts = user.failedLoginAttempts + 1;
    const locked = attempts >= maxAttempts;

    await this.database.user.update({
      where: { email },
      data: {
        failedLoginAttempts: attempts,
        lockedUntil: locked ? new Date(Date.now() + lockMs) : null,
      },
    });

    return { locked, attempts };
  }

  async resetFailedLogins(email: string): Promise<void> {
    await this.database.user.update({
      where: { email },
      data: { failedLoginAttempts: 0, lockedUntil: null },
    });
  }

  async markEmailVerified(userId: number): Promise<void> {
    await this.database.user.update({
      where: { id: userId },
      data: { emailVerified: true },
    });
  }

  async setPassword(userId: number, hashedPassword: string): Promise<void> {
    await this.database.user.update({
      where: { id: userId },
      data: {
        password: hashedPassword,
        tokenVersion: { increment: 1 },
        emailVerified: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
  }
  async claimUnverifiedAccount(userId: number): Promise<void> {
    await this.database.user.update({
      where: { id: userId },
      data: {
        password: null,
        emailVerified: true,
        tokenVersion: { increment: 1 },
      },
    });
  }
}
