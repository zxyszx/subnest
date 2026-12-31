import {
  UserRound, ShieldCheck, Palette, Languages, Images, ImagePlus, SlidersHorizontal,
  WalletCards, ArrowLeftRight, Sparkles, Cloud, CalendarDays, Globe, Braces, Inbox, Clock, Bell,
  type LucideIcon,
} from "lucide-react";
import type { SettingsSectionId } from "./settings-section-navigation";

// Only index static terms. Account data and credentials never enter directory search.
export const directory = {
  "settings-account": [UserRound, "账号 用户名 密码 手机 通行密钥 身份验证 恢复码 用户管理 password passkey mfa 2fa pocketbase"],
  "settings-access-security": [ShieldCheck, "访问 安全 登录 turnstile cloudflare 验证码 人机验证 access security"],
  "settings-appearance": [Palette, "明暗模式 深色 浅色 夜间 日间 颜色 风格 皮肤 玻璃 妙妙屋 theme dark light"],
  "settings-display": [Languages, "过期 隐藏 语言 中英文 language locale"],
  "settings-icon-sources": [Images, "图标源 logo favicon"],
  "settings-uploaded-icons": [ImagePlus, "上传 图片 logo upload"],
  "settings-data-config": [SlidersHorizontal, "分类 付款 支付方式 币种 货币 category payment currency"],
  "settings-budget": [WalletCards, "月度 限额 budget"],
  "settings-exchange": [ArrowLeftRight, "换算 货币 exchange rates"],
  "settings-ai-recognition": [Sparkles, "模型 截图 openai model"],
  "settings-cloud-backup": [Cloud, "备份 恢复 快照 s3 webdav backup restore"],
  "settings-calendar-feed": [CalendarDays, "日历 订阅 ics ical feed"],
  "settings-public-status": [Globe, "公开页 分享页 status public"],
  "settings-public-api": [Braces, "令牌 只读 接口 api token bearer"],
  "settings-newszxcn": [Inbox, "邮箱 邮件 newszxcn inbox"],
  "settings-timezone": [Clock, "地区 时间 timezone utc"],
  "settings-notifications": [Bell, "续费 提醒 推送 渠道 历史 telegram webhook 邮件 discord pushplus 钉钉 notification"],
} satisfies Record<SettingsSectionId, [LucideIcon, string]>;
