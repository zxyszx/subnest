import { expect, it } from "vitest";
import { netflixLoginCode } from "./shared-inbox-code";

const mail = { from: "Netflix <info@account.netflix.com>", subject: "Your Netflix sign-in code" };

it("keeps leading zeroes and reads localized subjects and HTML", () => {
  expect(netflixLoginCode({ ...mail, snippet: "Use 0123 to sign in" })).toBe("0123");
  expect(netflixLoginCode({ ...mail, subject: "Netflix 登入代碼", bodyHtml: "<style>.logo{width:1000px}</style><b>003456</b><p>© 2026 Netflix</p>" })).toBe("003456");
  expect(netflixLoginCode({ ...mail, subject: "Netflix 登录验证码", snippet: "您的验证码是095633。" })).toBe("095633");
});

it("skips other senders, ambiguous codes and non-login messages", () => {
  for (const change of [{ from: "info@netflix.com.example.org" }, { subject: "Invoice 123456" },
    { subject: "Password reset verification code" }, { snippet: "012345 or 123456" }, { snippet: "https://example.test/?id=123456" }]) {
    expect(netflixLoginCode({ ...mail, snippet: "012345", ...change })).toBeUndefined();
  }
});

it("requires a code context and rejects years, invoice numbers and numeric passwords", () => {
  expect(netflixLoginCode({ ...mail, snippet: "Sent in 2026" })).toBeUndefined();
  expect(netflixLoginCode({ ...mail, subject: "Your verification code", snippet: "Invoice 123456" })).toBeUndefined();
  expect(netflixLoginCode({ ...mail, subject: "Netflix 登录密码", snippet: "您的密码是 123456" })).toBeUndefined();
  expect(netflixLoginCode({ ...mail, subject: "Netflix 登录验证码", snippet: "您的验证码是 012345，如非本人请重置密码" })).toBe("012345");
});
