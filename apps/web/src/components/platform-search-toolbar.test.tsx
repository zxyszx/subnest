import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PlatformSearchToolbar } from "@/components/platform-search-toolbar";

const platforms = [
  "PrimeVideo",
  "Netflix",
  "ChatGPT",
  "YouTube",
  "HBO MAX",
  "Spotify",
  "iQIYI",
  "Disney+",
].map((name) => ({ name }));

function setViewportWidth(width: number) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("min-width: 1600px")
      ? width >= 1600
      : query.includes("min-width: 1280px")
        ? width >= 1280
        : query.includes("max-width: 767px")
          ? width <= 767
          : false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

describe("PlatformSearchToolbar", () => {
  beforeEach(() => {
    setViewportWidth(1378);
  });

  it("shows the current platform and keeps every platform accessible", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    render(<PlatformSearchToolbar platforms={platforms} selectedPlatform="Spotify" onPlatformChange={change}
      allLabel="全部平台" platformAriaLabel="平台筛选" searchValue="" onSearchChange={vi.fn()} searchPlaceholder="搜索" />);
    const trigger = screen.getByRole("combobox", { name: "平台筛选" });
    expect(trigger).toHaveTextContent("Spotify");
    await user.click(trigger);
    expect(screen.getAllByRole("option")).toHaveLength(platforms.length + 1);
    await user.click(screen.getByRole("option", { name: "Disney+" }));
    expect(change).toHaveBeenCalledWith("Disney+");
  });

  it("keeps search immediately available and preserves its value after blur", async () => {
    const user = userEvent.setup();
    const handleSearchChange = vi.fn();
    const { rerender } = render(
      <PlatformSearchToolbar
        platforms={platforms}
        selectedPlatform={null}
        onPlatformChange={vi.fn()}
        allLabel="全部平台"
        platformAriaLabel="平台筛选"
        searchValue=""
        onSearchChange={handleSearchChange}
        searchPlaceholder="搜索平台"
      />,
    );

    const input = screen.getByRole("searchbox", { name: "搜索平台" });
    await user.click(input);
    expect(input).toHaveFocus();
    await user.type(input, "s");
    expect(handleSearchChange).toHaveBeenCalledOnce();

    rerender(
      <PlatformSearchToolbar
        platforms={platforms}
        selectedPlatform={null}
        onPlatformChange={vi.fn()}
        allLabel="全部平台"
        platformAriaLabel="平台筛选"
        searchValue="spo"
        onSearchChange={handleSearchChange}
        searchPlaceholder="搜索平台"
      />,
    );
    input.blur();
    expect(input).toHaveValue("spo");
    expect(input).toBeVisible();
  });
});
