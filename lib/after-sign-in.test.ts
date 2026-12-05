import { describe, it, expect } from "vitest";
import { afterSignIn } from "./after-sign-in";

// Where a sign-in goes next (#644).
describe("afterSignIn", () => {
  it("sets up a required second factor before anything else", () => {
    expect(afterSignIn({ mustSetUpTwoFactor: true, welcome: true }, "/")).toBe("/account");
    expect(afterSignIn({ mustSetUpTwoFactor: true, mustChangePassword: true, welcome: true }, "/")).toBe("/account?section=sign-in&change=1");
  });

  it("welcomes a new account, which chooses its own password there", () => {
    expect(afterSignIn({ welcome: true, mustChangePassword: true }, "/b/media")).toBe("/welcome");
  });

  it("sends a password an admin reset to the account page, and anyone else on", () => {
    expect(afterSignIn({ mustChangePassword: true }, "/")).toBe("/account?section=sign-in&change=1");
    expect(afterSignIn({}, "/b/media")).toBe("/b/media");
    expect(afterSignIn(null, "/")).toBe("/");
  });
});
