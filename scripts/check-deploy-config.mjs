#!/usr/bin/env node
/**
 * 部署脚本契约检查。
 *
 * 触发时机：`pnpm check:deploy`、CI 质量门和发布前部署验证。
 * 前置依赖：Node.js；安装 Docker Compose v2 时会额外检查 compose config，未安装时跳过该部分。
 *
 * 架构位置：根 `check:deploy` 在 CI/本地检查一键部署脚本是否仍会生成必要密钥、
 * 保留已有配置，并在缺少 Docker 时给出可预测行为。
 *
 * 流程：
 *   临时目录 -> 假 docker -> 复制部署模板 -> 运行脚本 -> 检查 .env/compose
 *
 * 注意：这里会创建临时文件但不改仓库；每个临时目录都在 finally 清理。
 * 新增部署环境变量时要同步 env.example 和这些断言。
 */
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkCustomHeadHTMLDeployContract } from "./check-custom-head-html-deploy-contract.mjs";
import { checkDockerBuildContract } from "./check-docker-build-contract.mjs";
import { checkDockerProxyContract } from "./check-docker-proxy-contract.mjs";
import { checkWorkflowContracts } from "./check-workflow-contracts.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const deployScript = join(repoRoot, "deploy/docker-deploy.sh");

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    encoding: "utf8",
    ...options,
  });

  if (result.status !== 0) {
    throw new Error(
      [
        `Command failed: ${command} ${args.join(" ")}`,
        result.stdout.trim(),
        result.stderr.trim(),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  return result;
}

function commandWorks(command, args) {
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    encoding: "utf8",
  });
  return result.status === 0;
}

function parseEnvValue(path, key) {
  const content = readFileSync(path, "utf8");
  const line = content
    .split(/\r?\n/)
    .find((entry) => entry.startsWith(`${key}=`));
  if (!line) {
    throw new Error(`Missing ${key} in ${path}`);
  }
  // 部署脚本允许双引号/单引号包裹值；测试只关心真实 secret 长度，不关心引用形式。
  return line.slice(key.length + 1).replace(/^['"]|['"]$/g, "");
}

function prepareFakeDocker(tempDir) {
  const binDir = join(tempDir, "bin");
  mkdirSync(binDir, { recursive: true });

  const dockerPath = join(binDir, "docker");
  // 假 docker 只实现脚本启动所需的 `docker compose version`，任何额外调用都会让测试失败。
  writeFileSync(
    dockerPath,
    [
      "#!/usr/bin/env sh",
      'if [ "$1" = "compose" ] && [ "$2" = "version" ]; then',
      "  exit 0",
      "fi",
      'echo "unexpected docker invocation: $*" >&2',
      "exit 1",
      "",
    ].join("\n"),
  );
  chmodSync(dockerPath, 0o755);
  return binDir;
}

function runDeployScript(tempDir) {
  const binDir = prepareFakeDocker(tempDir);
  return spawnSync("bash", [deployScript], {
    cwd: tempDir,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${binDir}:${process.env.PATH ?? ""}`,
    },
  });
}

function checkGeneratedSecrets() {
  const tempDir = mkdtempSync(join(tmpdir(), "renewlet-deploy-ok-"));
  try {
    copyFileSync(join(repoRoot, "deploy/docker-compose.yml"), join(tempDir, "docker-compose.yml"));
    copyFileSync(join(repoRoot, "deploy/env.example"), join(tempDir, ".env"));

    const result = runDeployScript(tempDir);
    if (result.status !== 0) {
      throw new Error(`docker-deploy.sh failed unexpectedly:\n${result.stderr || result.stdout}`);
    }

    const envPath = join(tempDir, ".env");
    const pbKey = parseEnvValue(envPath, "PB_ENCRYPTION_KEY");
    if (pbKey.length !== 32) {
      throw new Error(`Expected generated PB_ENCRYPTION_KEY length 32, got ${pbKey.length}`);
    }

    const cronSecret = parseEnvValue(envPath, "CRON_SECRET");
    if (cronSecret.length === 0) {
      throw new Error("Expected generated CRON_SECRET to be non-empty");
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

function checkInvalidExistingPBKeyIsRejected() {
  const tempDir = mkdtempSync(join(tmpdir(), "renewlet-deploy-bad-"));
  try {
    copyFileSync(join(repoRoot, "deploy/docker-compose.yml"), join(tempDir, "docker-compose.yml"));

    const envPath = join(tempDir, ".env");
    const invalidEnv = [
      'PB_ENCRYPTION_KEY="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"',
      'CRON_SECRET="existing-cron-secret"',
      "",
    ].join("\n");
    writeFileSync(envPath, invalidEnv);

    const result = runDeployScript(tempDir);
    if (result.status === 0) {
      throw new Error("Expected docker-deploy.sh to reject invalid PB_ENCRYPTION_KEY");
    }
    if (!result.stderr.includes("PB_ENCRYPTION_KEY must be exactly 32 characters; got 44")) {
      throw new Error(`Expected clear PB_ENCRYPTION_KEY length error, got:\n${result.stderr}`);
    }
    // 错误 key 不能被脚本自动替换；已有部署一旦丢失原 key，历史加密数据将无法解密。
    if (readFileSync(envPath, "utf8") !== invalidEnv) {
      throw new Error("Invalid existing PB_ENCRYPTION_KEY was modified");
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

function checkComposeConfig() {
  if (!process.env.CI && !process.env.GITHUB_ACTIONS) {
    const skip = spawnSync("git", ["config", "--local", "--bool", "--get", "subnest.skipCompose"], {
      cwd: repoRoot, encoding: "utf8",
    });
    if (skip.status === 0 && skip.stdout.trim() === "true") return;
  }
  if (!commandWorks("docker", ["compose", "version"])) {
    console.warn("Skipping docker compose config checks because Docker Compose v2 is unavailable.");
    return;
  }

  run("docker", ["compose", "-f", "docker-compose.yml", "config"]);
  run("docker", ["compose", "-f", "deploy/docker-compose.yml", "--env-file", "deploy/env.example", "config"]);
  run("docker", ["compose", "-f", "docker-compose.ghcr.yml", "config"]);
}

function checkGoToolchainConsistency() {
  const goModPath = join(repoRoot, "apps/docker-server/go.mod");
  const goDirectives = [...readFileSync(goModPath, "utf8").matchAll(/^go\s+(\d+\.\d+\.\d+)\s*$/gm)];
  if (goDirectives.length !== 1) {
    throw new Error("apps/docker-server/go.mod must contain exactly one patch-level Go directive.");
  }
  const goVersion = goDirectives[0][1];

  const dockerfile = readFileSync(join(repoRoot, "Dockerfile"), "utf8");
  const dockerBuilder = /^FROM(?:\s+--platform=\S+)?\s+golang:(?<version>\d+\.\d+\.\d+)-\S+\s+AS\s+server-builder\s*$/m.exec(
    dockerfile,
  );
  if (!dockerBuilder?.groups?.version) {
    throw new Error("Dockerfile must keep a patch-pinned golang server-builder image.");
  }
  if (dockerBuilder.groups.version !== goVersion) {
    throw new Error(
      `Dockerfile Go version ${dockerBuilder.groups.version} must match go.mod ${goVersion}.`,
    );
  }

  const workflowDir = join(repoRoot, ".github/workflows");
  const workflowFiles = readdirSync(workflowDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.ya?ml$/.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  let setupGoCount = 0;

  // go.mod 是漏洞扫描、CI 构建和 Docker 发布的唯一 Go 版本源；漂移会把未修复的标准库带进成品。
  for (const workflowFile of workflowFiles) {
    const lines = readFileSync(join(workflowDir, workflowFile), "utf8").split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const usesMatch = /^(?<indent>\s*)(?:-\s+)?uses:\s*actions\/setup-go@\S+\s*$/.exec(
        lines[index],
      );
      if (!usesMatch?.groups) {
        continue;
      }

      setupGoCount += 1;
      const usesIndent = usesMatch.groups.indent.length;
      let stepEnd = lines.length;
      for (let candidate = index + 1; candidate < lines.length; candidate += 1) {
        const nextStep = /^(?<indent>\s*)-\s+/.exec(lines[candidate]);
        if (nextStep?.groups && nextStep.groups.indent.length <= usesIndent) {
          stepEnd = candidate;
          break;
        }
      }

      const stepLines = lines.slice(index, stepEnd);
      const versionFileValues = stepLines.flatMap((line) => {
        const match = /^\s*go-version-file:\s*(?<value>.+?)\s*$/.exec(line);
        return match?.groups ? [match.groups.value.replace(/^['"]|['"]$/g, "")] : [];
      });
      if (stepLines.some((line) => /^\s*go-version:\s*/.test(line))) {
        throw new Error(`${workflowFile} setup-go step must not hardcode go-version.`);
      }
      if (
        versionFileValues.length !== 1 ||
        versionFileValues[0] !== "apps/docker-server/go.mod"
      ) {
        throw new Error(
          `${workflowFile} setup-go step must use go-version-file: apps/docker-server/go.mod.`,
        );
      }
    }
  }

  if (setupGoCount === 0) {
    throw new Error("At least one GitHub Actions workflow must configure actions/setup-go.");
  }
}

function checkDockerSelfUpdateLayout() {
  const dockerfile = readFileSync(join(repoRoot, "Dockerfile"), "utf8");
  const containerInit = readFileSync(join(repoRoot, "apps/docker-server/cmd/container-init/main.go"), "utf8");
  const compose = readFileSync(join(repoRoot, "deploy/docker-compose.yml"), "utf8");
  const releaseWorkflow = readFileSync(join(repoRoot, ".github/workflows/release-publish.yml"), "utf8");

  // 页面内更新依赖 Dockerfile、静态 init、compose、release 资产四处同频；这里把布局当契约锁住。
  for (const snippet of [
    "/opt/renewlet/current/renewlet",
    "RENEWLET_SELF_UPDATE_ENABLED=true",
    "COPY --from=server-builder --chown=1000:1000 /out/renewlet /opt/renewlet/current/renewlet",
    'ENTRYPOINT ["/container-init"]',
  ]) {
    if (!dockerfile.includes(snippet)) {
      throw new Error(`Dockerfile must keep self-update layout snippet: ${snippet}`);
    }
  }
  for (const { pattern, label } of [
    { pattern: /stableBinaryPath\s*=\s*"\/renewlet"/, label: "stable /renewlet path" },
    { pattern: /renewletBinaryPath\s*=\s*"\/opt\/renewlet\/current\/renewlet"/, label: "replaceable binary path" },
    { pattern: /dataPath\s*=\s*"\/pb_data"/, label: "PocketBase data path" },
    { pattern: /backupPath\s*=\s*"\/opt\/renewlet\/backups"/, label: "self-update backup path" },
    { pattern: /os\.Symlink\(targetPath, linkPath\)/, label: "stable symlink creation" },
    { pattern: /os\.Lchown/, label: "symlink-safe ownership" },
    { pattern: /syscall\.Setgroups/, label: "all-thread supplementary group cleanup" },
    { pattern: /syscall\.Setgid/, label: "all-thread gid drop" },
    { pattern: /syscall\.Setuid/, label: "all-thread uid drop" },
    { pattern: /unix\.Exec/, label: "PID 1 exec" },
  ]) {
    if (!pattern.test(containerInit)) {
      throw new Error(`container-init must keep runtime ownership and exec contract: ${label}`);
    }
  }
  if (existsSync(join(repoRoot, "deploy/docker-entrypoint.sh"))) {
    throw new Error("The removed shell Docker entrypoint must not return alongside container-init.");
  }
  if (!compose.includes('test: [ "CMD", "/renewlet", "healthcheck" ]')) {
    throw new Error("Docker healthcheck must keep /renewlet as the stable entrypoint");
  }
  for (const snippet of [
    "Build Linux self-update binaries",
    "pnpm --filter @renewlet/client build",
    "renewlet_${{ needs.metadata.outputs.version }}_linux_amd64.tar.gz",
    "renewlet_${{ needs.metadata.outputs.version }}_linux_arm64.tar.gz",
    "sha256sum renewlet_${{ needs.metadata.outputs.version }}_linux_*.tar.gz > checksums.txt",
  ]) {
    if (!releaseWorkflow.includes(snippet)) {
      throw new Error(`release-publish.yml must keep self-update release asset snippet: ${snippet}`);
    }
  }
  // GitHub Release 仍交给 softprops；RC 前置清理只移除同 tag 残留 draft，避免首次发布撞 duplicate tag。
  for (const snippet of [
    "Cleanup stale draft release",
    "if: ${{ needs.metadata.outputs.is-stable != 'true' }}",
    "uses: actions/github-script@v9.0.0",
    "item.draft && item.tag_name === tag",
    "github.rest.repos.deleteRelease",
    "uses: softprops/action-gh-release@v3.0.2",
    "fail_on_unmatched_files: true",
  ]) {
    if (!releaseWorkflow.includes(snippet)) {
      throw new Error(`release-publish.yml must keep GitHub Release hygiene snippet: ${snippet}`);
    }
  }
}

function checkRuntimeReleaseSecretPathRemoved() {
  const removedHelper = join(repoRoot, "scripts/write-cloudflare-worker-secrets-file.mjs");
  const removedRuntimeReleaseSecretEnv = ["RENEWLET", "GITHUB", "TOKEN"].join("_");
  if (existsSync(removedHelper)) {
    throw new Error("Cloudflare Worker secrets helper must stay removed; release checks do not use runtime secret envs.");
  }

  const files = [
    ".env.example",
    "deploy/env.example",
    ".github/workflows/release-publish.yml",
  ];

  // 已发布 release notes 是历史记录，不能为了新 runtime 契约回写旧版本说明；这里仅守当前部署入口。
  for (const relativePath of files) {
    const content = readFileSync(join(repoRoot, relativePath), "utf8");
    for (const snippet of [
      removedRuntimeReleaseSecretEnv,
      "write-cloudflare-worker-secrets-file",
      "worker-secrets",
      "--secrets-file",
    ]) {
      if (content.includes(snippet)) {
        throw new Error(`${relativePath} must not contain removed runtime release secret path: ${snippet}`);
      }
    }
  }
}

run("bash", ["-n", deployScript]);
checkGeneratedSecrets();
checkInvalidExistingPBKeyIsRejected();
checkGoToolchainConsistency();
checkDockerSelfUpdateLayout();
checkDockerBuildContract(repoRoot);
checkCustomHeadHTMLDeployContract(repoRoot);
checkDockerProxyContract(repoRoot);

checkWorkflowContracts(repoRoot);
checkRuntimeReleaseSecretPathRemoved();
checkComposeConfig();

console.log("Deployment configuration checks passed.");
