import { describe, expect, it } from "vitest";

import { mailDocument, relativeMailTime } from "@/pages/shared-inbox";

describe("shared inbox email rendering", () => {
  it("keeps responsive styles but excludes head scripts and redirects", () => {
    const html = mailDocument('<head><meta http-equiv="refresh" content="0"><script>unsafe()</script><style>@media(max-width:480px){.logo{display:none}}</style></head><body>Message</body>');
    expect(html).toContain(".logo{display:none}");
    expect(html).not.toContain("unsafe()");
    expect(html).not.toContain("refresh");
    expect(html).toContain("default-src 'none'");
  });

  it("marks wide tables without stretching compact buttons", () => {
    const html = mailDocument('<table width="640"><tr><td><table style="width:120px"></table></td></tr></table>');
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelectorAll("table[data-mail-wide]")).toHaveLength(1);
    expect(doc.querySelector("table[data-mail-wide]")?.getAttribute("width")).toBe("640");
  });

  it("opens safe links in an isolated new tab", () => {
    const html = mailDocument('<a href="https://example.com/verify">Verify</a>');

    expect(html).toContain('href="https://example.com/verify"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("removes active and unsupported link schemes", () => {
    const html = mailDocument('<a href="javascript:alert(1)">Unsafe</a><a href="data:text/html,x">Data</a>');

    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("data:text/html");
  });
});

it("formats recent mail without negative ages or invalid dates", () => {
  const now = Date.parse("2027-01-01T12:00:00Z");
  expect(relativeMailTime("2027-01-01T11:59:01Z", now, "zh-CN")).toBe("刚刚");
  expect(relativeMailTime("2027-01-01T11:59:00Z", now, "zh-CN")).toBe("1分钟前");
  expect(relativeMailTime("2027-01-01T11:00:00Z", now, "en-US")).toBe("1 hour ago");
  expect(relativeMailTime("bad", now, "zh-CN")).toBe("");
});
