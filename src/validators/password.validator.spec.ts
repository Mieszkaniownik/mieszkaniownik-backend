import { NicePasswordConstraint, USERNAME_PATTERN } from "./password.validator";

describe("password and username rules", () => {
  const c = new NicePasswordConstraint();
  it("requires 12+ chars", () => {
    expect(c.validate("Abcdef1!xyz")).toBe(false);
    expect(c.validate("Abcdef1!xyzw")).toBe(true);
  });
  it("validates usernames", () => {
    expect(USERNAME_PATTERN.test("ab")).toBe(false);
    expect(USERNAME_PATTERN.test("jan.kowalski_1")).toBe(true);
    expect(USERNAME_PATTERN.test("a b c")).toBe(false);
    expect(USERNAME_PATTERN.test("x".repeat(33))).toBe(false);
  });
});
