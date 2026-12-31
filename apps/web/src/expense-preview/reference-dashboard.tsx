import { useState } from "react";
import { Header } from "@/components/header";
import { useRouteReady } from "@/components/route-progress";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useI18n } from "@/i18n/I18nProvider";
import "./reference-dashboard.css";

type Label = readonly [string, string];
type Panel = { title: Label; subtitle?: Label; empty?: Label; wide?: boolean; plot?: boolean; legend?: Label[] };
const dashboardMetricNotes = [
  ["计入流量统计的服务器", "Servers included in traffic totals"],
  ["上传速率", "Upload speed"],
  ["连接数 · IP 数", "Connections · IPs"],
  ["在线服务器", "Servers online"],
  ["设有流量限额的服务器", "Servers with a traffic limit"],
  ["超额用户", "Users over quota"],
] satisfies Label[];
const tabs = {
  dashboard: {
    title: ["仪表盘", "Dashboard"],
    metrics: [["已用流量", "Traffic used"], ["实时网速", "Live speed"], ["在线", "Online"], ["服务器", "Servers"], ["有限额服务器配额", "Server quota"], ["用户状态", "User status"]],
    panels: [
      { title: ["近 30 天每日流量", "Daily traffic over 30 days"], subtitle: ["每天的总用量，虚线为 7 日均值", "Daily totals and 7-day average"], wide: true, plot: true, legend: [["7 日均值", "7-day average"], ["日消耗", "Daily usage"]] },
      { title: ["实时网速", "Live speed"], subtitle: ["所有服务器汇总 · 打开页面后开始记录", "All servers · recorded after opening this page"], empty: ["暂无网速记录", "No speed measurements"], plot: true, legend: [["上传", "Upload"], ["下载", "Download"]] },
      { title: ["用户用量排行", "User traffic ranking"] },
      { title: ["节点用量排行", "Node traffic ranking"] },
      { title: ["流量去向", "Traffic distribution"], subtitle: ["按服务器", "By server"], empty: ["暂无服务器", "No servers"] },
    ],
  },
  users: {
    title: ["用户", "Users"],
    metrics: [["用户总数", "Total users"], ["今天活跃", "Active today"], ["人均用量", "Average usage"], ["超额 / 接近额度", "Over / near quota"], ["7 天内到期", "Expiring within 7 days"]],
    panels: [
      { title: ["配额使用分布", "Quota distribution"], subtitle: ["按本周期已用 / 套餐额度分档", "Usage relative to plan quota"] },
      { title: ["套餐分布", "Plan distribution"], subtitle: ["内圈人数 · 外圈本周期用量", "Users and current-cycle usage"] },
      { title: ["每日活跃用户", "Daily active users"], subtitle: ["近 30 天", "Last 30 days"], plot: true },
    ],
    columns: [["用户", "User"], ["套餐", "Plan"], ["本期用量", "Usage"], ["本周期配额", "Quota"], ["实时网速", "Live speed"], ["连接", "Connections"]],
  },
  nodes: {
    title: ["节点", "Nodes"],
    metrics: [["节点总数", "Total nodes"], ["有流量 / 连接", "Traffic / connections"], ["最忙的节点", "Busiest node"], ["当前连接", "Current connections"]],
    panels: [
      { title: ["流量地图", "Traffic map"], subtitle: ["按服务器分区", "Grouped by server"], wide: true },
      { title: ["协议构成", "Protocol distribution"], subtitle: ["内圈节点数 · 外圈用量", "Node counts and usage"] },
    ],
    columns: [["节点", "Node"], ["服务器", "Server"], ["协议", "Protocol"], ["本期用量", "Usage"], ["实时网速", "Live speed"], ["连接", "Connections"], ["在线用户", "Online users"]],
  },
  servers: {
    title: ["服务器", "Servers"],
    metrics: [["在线", "Online"], ["总网速", "Total speed"], ["已用流量", "Traffic used"], ["配额吃紧", "Quota at risk"], ["当前连接", "Current connections"]],
    panels: [
      { title: ["配额会不会提前用完", "Quota forecast"], subtitle: ["横轴周期已过，纵轴配额已用", "Cycle elapsed and quota used"], plot: true },
      { title: ["续费日历", "Renewal calendar"], subtitle: ["未来 60 天到期的服务器", "Servers due in the next 60 days"] },
    ],
    columns: [["服务器", "Server"], ["状态", "Status"], ["用量", "Usage"], ["配额", "Quota"], ["实时网速", "Live speed"], ["连接", "Connections"]],
  },
} satisfies Record<string, { title: Label; metrics: Label[]; panels: Panel[]; columns?: Label[] }>;

const periods = [["今天", "Today"], ["本周", "This week"], ["本月", "This month"]] as const;

export default function ReferenceDashboard() {
  const { locale, t } = useI18n();
  const [period, setPeriod] = useState<number>(2);
  useRouteReady(false);
  const label = (value: Label) => value[locale === "zh-CN" ? 0 : 1];
  const empty = label(["暂无数据", "No data"]);

  return <>
    <Header />
    <main className="traffic-reference" data-testid="expense-dashboard">
      <Tabs defaultValue="dashboard">
        <div className="traffic-reference-toolbar">
          <TabsList aria-label={t("expensePreview.text97")}>
            {Object.entries(tabs).map(([id, tab]) => <TabsTrigger key={id} value={id}>{label(tab.title)}</TabsTrigger>)}
          </TabsList>
          <div className="traffic-reference-periods" role="group" aria-label={label(["统计时段", "Reporting period"])}>
            {periods.map((name, index) => <Button key={name[1]} type="button" size="sm" variant={period === index ? "default" : "ghost"}
              aria-pressed={period === index} onClick={() => setPeriod(index)}>{label(name)}</Button>)}
          </div>
        </div>

        <p className="mt-3 text-sm text-muted-foreground">
          {label(["尚未接入流量数据，横线表示暂无记录。", "Traffic data is not connected. A dash indicates unavailable data."])}
        </p>
        {Object.entries(tabs).map(([id, tab]) => <TabsContent key={id} value={id} className="mt-4">
          <div className="traffic-reference-metrics">
            {tab.metrics.map((metric, index) => {
              const name = id === "dashboard" && index === 0
                ? `${label(periods[period]!)}${label(["已用", " used"])}`
                : label(metric);
              const note = id === "dashboard" ? dashboardMetricNotes[index] : periods[period];
              return <Card key={metric[1]} className="traffic-reference-metric">
                <div>{name}</div><strong>—</strong>{note && <small>{label(note)}</small>}
              </Card>;
            })}
          </div>

          <div className="traffic-reference-panels" data-view={id}>
            {tab.panels.map((panel: Panel) => <Card key={panel.title[1]} className="traffic-reference-panel" data-wide={panel.wide || undefined}>
              <h2>{label(panel.title)}</h2>
              <p>{panel.subtitle ? label(panel.subtitle) : label(periods[period]!)}</p>
              <div className="traffic-reference-empty" data-plot={panel.plot || undefined}>{panel.empty ? label(panel.empty) : empty}</div>
              {panel.legend && <div className="traffic-reference-legend">
                {panel.legend.map(item => <span key={item[1]}>{label(item)}</span>)}
              </div>}
            </Card>)}
          </div>

          {id === "dashboard" ? <div className="traffic-reference-panels" data-view="dashboard-bottom">
            <Card className="traffic-reference-panel">
              <h2>{label(["需要处理", "Needs attention"])}</h2>
              <p>{label(["按严重程度排序", "Sorted by severity"])}</p>
              <div className="traffic-reference-empty">{empty}</div>
            </Card>
            <Card className="traffic-reference-panel">
              <h2>{label(["服务器状态", "Server status"])}</h2>
              <p>{label(["条形表示配额使用量，竖线表示时间进度", "Bars show quota used, markers show time elapsed"])}</p>
              <div className="traffic-reference-empty">{label(["暂无服务器", "No servers"])}</div>
            </Card>
          </div> : "columns" in tab && <Card className="traffic-reference-panel traffic-reference-table">
            <h2>{label(tab.title)}</h2>
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-left text-sm">
                <thead><tr>{tab.columns.map(column => <th key={column[1]} scope="col" className="p-3">{label(column)}</th>)}</tr></thead>
                <tbody><tr><td colSpan={tab.columns.length} className="p-6 text-center text-muted-foreground">{empty}</td></tr></tbody>
              </table>
            </div>
          </Card>}
        </TabsContent>)}
      </Tabs>
    </main>
  </>;
}
