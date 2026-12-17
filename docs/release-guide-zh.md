# SubNest 发布更新手册

## 本地预检

没有 Docker Compose v2 的开发机在当前仓库执行一次 `git config --local subnest.skipCompose true`。之后运行 `pnpm check:deploy` 和 `pnpm release:preflight` 时自动跳过本机 Compose 探测和配置解析，保留其他部署检查。CI 忽略此设置。

安装 Compose v2 后执行 `git config --local --unset subnest.skipCompose` 恢复自动探测。

## 发布流程

1. 核对远端 main 和版本标签，选择未占用的版本号。
2. 运行 `node scripts/release.mjs sync-version <版本号>`，在 `docs/release-notes` 添加中英文说明。
3. 运行 `pnpm lint`、`pnpm typecheck` 和 `pnpm release:preflight <版本号>`，检查提交范围。
4. 推送发布分支，等待合并请求检查通过。合并后核对代码，在 main 的合并提交上创建并推送版本标签。
5. 确认发布工作流成功，核对镜像、安装包、校验文件和正式版页面。
