import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { NewSzxcnAdminPanel } from "@/components/newszxcn-admin-panel";

const mocks = vi.hoisted(() => ({ getConfig: vi.fn(), mailboxes: vi.fn(), links: vi.fn(), folders: vi.fn() }));
vi.mock("@/services/newszxcn-service", () => ({ newszxcnService: mocks }));
vi.mock("@/hooks/use-sharing",()=>({useSharingAccounts:()=>({data:{accounts:[{familySharingEnabled:true,verificationMode:"email",mailboxId:"mailbox-1",folderIds:["custom"]}]}})}));
vi.mock("@/i18n/I18nProvider", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

function renderPanel() {
  return render(<QueryClientProvider client={new QueryClient()}><NewSzxcnAdminPanel showHeader={false} /></QueryClientProvider>);
}

describe("NewSzxcnAdminPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getConfig.mockResolvedValue({ integration: { baseUrl: "https://mail.example.test" } });
    mocks.mailboxes.mockResolvedValue({ items: [{ id: "mailbox-1", address: "netflix01@example.test" }] });
    mocks.links.mockResolvedValue({ links: [{ id: "link-1", mailboxId: "mailbox-1", mailboxAddress: "netflix01@example.test", shortUrl: "https://example.test/s/key", folderIds: ["inbox", "custom"], windowMinutes: 30, expiresAt: null, status: "active", createdAt: "2026-10-07", updatedAt: "2026-10-07" }] });
    mocks.folders.mockResolvedValue({ items: [{ id: "inbox", name: "Inbox", role: "inbox" }, { id: "custom", name: "Netflix" }] });
  });

  it("shows family mailbox usage without standalone links",async()=>{
    renderPanel();
    expect(await screen.findByText("已分享")).toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"管理分享"})).not.toBeInTheDocument();
    expect(mocks.links).not.toHaveBeenCalled();
  });
});
