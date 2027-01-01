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

it("handles repeated Netflix login headings in Chinese", () => {
  const subject = "Netflix：您的登录代码";
  expect(netflixLoginCode({ ...mail, subject, snippet: "输入此代码登录 输入此代码登录 0382 在您的设备上输入以上代码" })).toBe("0382");
  expect(netflixLoginCode({ ...mail, subject, bodyHtml: "<h1>输入此代码登录</h1><div>0382</div>" })).toBe("0382");
  expect(netflixLoginCode({ ...mail, subject, snippet: "输入此代码登录 0382 或 8384" })).toBeUndefined();
});

it("checks the snippet and matching detail together and excludes temporary access", () => {
  expect(netflixLoginCode({ ...mail, subject: "Netflix：您的登入代碼", snippet: "輸入此代碼登入 0382", bodyText: "0382 如果這不是您，請重設密碼" })).toBe("0382");
  expect(netflixLoginCode({ ...mail, snippet: "Use 00123", bodyText: "Use 00123. If you didn’t request this, reset your password" })).toBe("00123");
  expect(netflixLoginCode({ ...mail, snippet: "Use 0382", bodyText: "Use 0482" })).toBeUndefined();
  for (const snippet of ["Temporary access code 0382", "临时访问代码 0382", "Use 0382…", "Use 0382 Household", "Use 0382 invoice", "Use 2026", "Use 0382?code=1234"]) {
    expect(netflixLoginCode({ ...mail, snippet })).toBeUndefined();
  }
});

it("requires explicit login instructions for year-like codes", () => {
  expect(netflixLoginCode({ ...mail, snippet: "Use 2026" })).toBeUndefined();
  expect(netflixLoginCode({ ...mail, snippet: "输入此代码登录 2026 年" })).toBeUndefined();
  expect(netflixLoginCode({ ...mail, snippet: "输入此代码登录 2026 在您的设备上输入以上代码" })).toBe("2026");
  expect(netflixLoginCode({ ...mail, snippet: "Your sign-in code is 1998" })).toBe("1998");
  expect(netflixLoginCode({ ...mail, snippet: "如果您有疑问，请输入此代码登录 0382" })).toBe("0382");
});
