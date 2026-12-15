import { describe, expect, it } from "vitest";
import { checkEmail, checkNewPassword, describeAuthError } from "./authErrors";
import { parseAuthLink } from "./authLink";
import { checkRlName, cleanRlName } from "./rlName";
import { escapeLike } from "./playerLinking";

describe("describeAuthError", () => {
  it.each([
    [{ code: "invalid_credentials" }, "invalid_credentials", "password"],
    [{ message: "Invalid login credentials" }, "invalid_credentials", "password"],
    [{ code: "email_not_confirmed" }, "email_not_confirmed", undefined],
    [{ code: "user_already_exists" }, "user_already_exists", "email"],
    [{ code: "weak_password" }, "weak_password", "password"],
    [{ code: "over_email_send_rate_limit", status: 429 }, "rate_limited", undefined],
    [{ code: "unexpected_failure", message: "Error sending confirmation email", status: 500 }, "email_failed", undefined],
    [{ name: "AuthRetryableFetchError", message: "Failed to fetch", status: 0 }, "offline", undefined],
    [{ message: "Load failed" }, "offline", undefined],
    [null, "unknown", undefined],
  ])("%o", (err, code, field) => {
    const problem = describeAuthError(err);
    expect(problem.code).toBe(code);
    expect(problem.field).toBe(field);
  });

  it("says how long to wait, and never repeats the raw message", () => {
    const wait = describeAuthError({ code: "over_email_send_rate_limit", message: "For security purposes, you can only request this after 42 seconds." });
    expect(wait.message).toContain("42 seconds");
    expect(describeAuthError({ message: "Database error saving new user" }).message).not.toMatch(/database/i);
  });
});

it("checks email and new password", () => {
  expect(checkEmail("")).toBeTruthy();
  expect(checkEmail("me@site")).toBeTruthy();
  expect(checkEmail(" me@site.com ")).toBeNull();
  expect(checkNewPassword("1234567")).toBeTruthy();
  expect(checkNewPassword("12345678")).toBeNull();
});

it("reads what an emailed link said", () => {
  expect(parseAuthLink("https://x.app/#access_token=a&type=recovery")).toEqual({ type: "recovery", failed: false });
  expect(parseAuthLink("https://x.app/#error=access_denied&error_code=otp_expired")).toEqual({ type: null, failed: true });
  expect(parseAuthLink("https://x.app/auth?mode=signup")).toEqual({ type: null, failed: false });
});

it("tidies and checks in-game names", () => {
  expect(cleanRlName("  The ​  Boss ")).toBe("The Boss");
  expect(checkRlName("​ ")).toBeTruthy();
  expect(checkRlName("me@site.com")).toMatch(/email/);
  expect(checkRlName("x".repeat(33))).toBeTruthy();
  expect(checkRlName("ジャスティン_99")).toBeNull();
  expect(escapeLike("a_b%c")).toBe("a\\_b\\%c");
});
