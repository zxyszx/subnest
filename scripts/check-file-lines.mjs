#!/usr/bin/env node

/**
 * 检查手写文件是否超过默认 800 行的上限（check-file-lines.mjs）。
 *
 * 架构位置：根 package script 和 test:all 会调用该守卫，防止拆分后的源码、
 * 测试、样式、脚本与 i18n 文件再次膨胀到难以维护。
 *
 * 注意：这里刻意排除锁文件、生成索引、构建产物和 PocketBase 数据目录；
 * 新增生成物目录时必须同步 EXCLUDED_PATHS，否则守卫会把机器生成内容误报为手写代码。
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const DEFAULT_LIMIT = 800;
const limit = Number.parseInt(process.env.FILE_LINE_LIMIT ?? String(DEFAULT_LIMIT), 10);

// 这些文件在行数守卫启用前已经超过默认上限。保留当前基线是为了让发布质量门
// 关注新增膨胀；任何继续增长都会再次失败，后续拆分时可逐项从这里移除。
const LEGACY_OVERSIZED_LIMITS = new Map([
  ["apps/docker-server/cmd/renewlet/app_data_routes.go", 989],
  ["apps/web/src/components/subscription-form-fields.tsx", 878],
  ["apps/web/src/pages/subscriptions.tsx", 835],
]);

const CHECKED_EXTENSIONS = new Set([
  ".css",
  ".go",
  ".js",
  ".jsx",
  ".json",
  ".mjs",
  ".ts",
  ".tsx",
  ".yaml",
  ".yml",
  ".md",
]);

const EXCLUDED_PATHS = [
  // Upstream comparison snapshots are evidence, not maintained SubNest source.
  /^migration\/miaomiaowu\//,
  /^migration\/reference-x\//,
  // Rebuilt by tools/reference-x/trace-feature-fields.mjs.
  /^docs\/migration\/feature-field-evidence\.json$/,
  /^pnpm-lock\.yaml$/,
  /(^|\/)go\.sum$/,
  /(^|\/)node_modules\//,
  /(^|\/)dist\//,
  /(^|\/)coverage\//,
  /(^|\/)pb_data\//,
  /^apps\/docker-server\/internal\/static\//,
  /^apps\/web\/src\/i18n\/catalog-keys\.ts$/,
  /^docs\/public-api\.openapi\.json$/,
  /^packages\/shared\/data\/currency-region-hints\.json$/,
];

function trackedAndNewFiles() {
  // 同时检查已跟踪和未跟踪文件，防止新建大文件在 commit 前绕过守卫。
  const output = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
  });
  return output.split("\n").filter(Boolean);
}

function extensionOf(file) {
  const index = file.lastIndexOf(".");
  return index >= 0 ? file.slice(index) : "";
}

function shouldCheck(file) {
  if (!CHECKED_EXTENSIONS.has(extensionOf(file))) return false;
  return !EXCLUDED_PATHS.some((pattern) => pattern.test(file));
}

function lineCount(file) {
  const text = readFileSync(file, "utf8");
  if (text.length === 0) return 0;
  // 兼容没有尾随换行的文件；直接 split 会把末尾空段多算一行。
  return text.endsWith("\n") ? text.split("\n").length - 1 : text.split("\n").length;
}

const violations = trackedAndNewFiles()
  .filter((file) => existsSync(file))
  .filter(shouldCheck)
  .map((file) => ({ file, lines: lineCount(file) }))
  .filter((entry) => entry.lines > (LEGACY_OVERSIZED_LIMITS.get(entry.file) ?? limit))
  .sort((a, b) => b.lines - a.lines || a.file.localeCompare(b.file));

if (violations.length > 0) {
  console.error(`File line limit exceeded (${limit} lines):`);
  for (const violation of violations) {
    console.error(`${String(violation.lines).padStart(5, " ")} ${violation.file}`);
  }
  process.exit(1);
}

console.log(`All checked hand-written files are <= ${limit} lines.`);
