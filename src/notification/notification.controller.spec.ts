import "reflect-metadata";

import { GUARDS_METADATA } from "@nestjs/common/constants";

import { AuthGuard } from "../auth/auth.guard";
import { ROLES_KEY } from "../auth/roles/role.decorator";
import { RoleGuard } from "../auth/roles/role.guard";
import { Role } from "../generated/prisma/client";
import { NotificationController } from "./notification.controller";

function getGuards(target: object): unknown[] {
  const guards = Reflect.getMetadata(GUARDS_METADATA, target) as
    | unknown[]
    | undefined;
  return guards ?? [];
}

function getRoles(target: object): Role[] {
  const roles = Reflect.getMetadata(ROLES_KEY, target) as Role[] | undefined;
  return roles ?? [];
}

function getHandler(method: keyof NotificationController): object {
  const descriptor = Object.getOwnPropertyDescriptor(
    NotificationController.prototype,
    method,
  );
  return descriptor?.value as object;
}

describe("NotificationController authorization", () => {
  it("requires authentication at the controller level", () => {
    expect(getGuards(NotificationController)).toContain(AuthGuard);
  });

  const adminOnly: (keyof NotificationController)[] = [
    "create",
    "findAll",
    "getStats",
    "findOne",
    "remove",
    "retry",
    "cleanup",
  ];

  it.each(adminOnly)("%s is admin-only", (method) => {
    const handler = getHandler(method);

    expect(getGuards(handler)).toContain(RoleGuard);
    expect(getRoles(handler)).toContain(Role.ADMIN);
  });

  it("findMy is available to any authenticated user", () => {
    const handler = getHandler("findMy");

    expect(getRoles(handler)).not.toContain(Role.ADMIN);
  });
});
