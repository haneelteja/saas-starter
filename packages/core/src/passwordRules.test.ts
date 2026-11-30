import { describe, expect, it } from "vitest";
import { passwordError } from "./passwordRules";

describe("password rules", () => {
  it("accepts a password with every kind of character", () => {
    expect(passwordError("Abcd1!")).toBeNull();
  });
  it("names the first rule that isn't met", () => {
    expect(passwordError("Ab1!")).toMatch(/at least 5/);
    expect(passwordError("abcd1!")).toMatch(/uppercase/);
    expect(passwordError("ABCD1!")).toMatch(/lowercase/);
    expect(passwordError("Abcde!")).toMatch(/number/);
    expect(passwordError("Abcde1")).toMatch(/special/);
  });
});
