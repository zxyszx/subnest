import { describe, expect, it } from "vitest";

import { mailDocument } from "@/pages/shared-inbox";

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
