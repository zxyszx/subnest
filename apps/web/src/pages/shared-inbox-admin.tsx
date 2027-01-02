import { Header } from "@/components/header";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { NewSzxcnAdminPanel } from "@/components/newszxcn-admin-panel";

const copy = { title: "共享收件箱", help: "在这里连接邮箱，在订阅的家庭共享中选择邮箱、文件夹和邮件查看范围。" };

export default function SharedInboxAdmin() {
  return <div className="app-page bg-background"><Header /><main className="app-main workspace-list-layout"><WorkspacePageHeading title={copy.title} description={copy.help} /><NewSzxcnAdminPanel showHeader={false} /></main></div>;
}
