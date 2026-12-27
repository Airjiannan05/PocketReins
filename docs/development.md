# 验证与构建

以下命令都在 PocketReins 目录运行。测试结果见 [VERIFICATION.md](../VERIFICATION.md)。

```bash
npm ci --ignore-scripts
npm test                # 单元测试
npm run test:app        # App 界面联调，需要 Chrome 和 OpenSSL，三个脚本也可以分别运行
npm run test:cli        # 真实 Codex 命令行，对接本地模拟模型
npm run test:table      # 真实 Codex 和 Antigravity 开一次圆桌会议，后者使用已登录的账号和额度
npm run test:service    # 后台服务，用真实的 systemd，名称、端口和数据都是临时的
npm run phone           # 打开虚拟手机，安装并启动 dist/ 里最新的 App
npm run test:phone      # 在虚拟手机上测试 App，可在后面加 -- 旧版.apk 测试更新
npm run test:cli:live   # 真实 Antigravity，使用已登录的账号和额度
npm run check:secrets   # 检查有没有泄漏密钥
npm run android         # 构建 APK
npm run release         # 测试、查密钥、构建并打包发布包
```

## 密钥检查

`npm run check:secrets` 用 [gitleaks](https://github.com/gitleaks/gitleaks) 检查会上传的文件和全部 git 历史，并和这台电脑上真实的签名密钥、配对密钥、微信登录凭据逐个比对。检查在本机进行，不上传内容，结果里不显示密钥原文。首次使用会下载固定版本的 gitleaks 并核对校验值，目前支持 Linux。

- **发版时**：`npm run release` 会自动检查源码、发布包和 APK，发现问题就停止。
- **提交时**：克隆仓库后运行一次 `git config core.hooksPath .githooks`，以后每次提交前自动检查。
- **上传后**：GitHub Actions 会在每次推送和合并请求时再查一遍。

误报时，在那一行末尾加注释 `gitleaks:allow`，或在 `.gitleaks.toml` 里排除，加之前先确认它真的不是密钥。如果密钥已经上传，要立即更换，只删除文件不够，因为 git 历史里还有。

## GitHub 自动测试

每次推送和合并请求时，GitHub Actions 会运行单元测试（Node.js 22.16 和 24）和三个 Chrome 界面联调，不使用任何账号。真实的 Codex、Antigravity、后台服务和虚拟手机仍要在本机测试，发版前运行。

## 虚拟手机

`npm run phone` 在电脑上打开一台 Android 15 虚拟手机，可以放在 VS Code 旁边。需要 Linux、KVM 和约 8 GB 磁盘空间。先安装 [Android 命令行工具](https://developer.android.com/studio#command-line-tools-only)到 `~/.local/share/android-sdk/cmdline-tools/latest/`，再运行：

```bash
S=~/.local/share/android-sdk
$S/cmdline-tools/latest/bin/sdkmanager --sdk_root=$S platform-tools emulator 'system-images;android-35;google_apis;x86_64'
```

- 装在别处时设置 `POCKETREINS_SDK`。虚拟手机的数据也在这个目录里，不需要时整个删除即可。
- `npm run test:phone` 每次从干净的虚拟手机开始，结束后不留下任何改动，也不接触真手机的配对。它使用测试证书，不经过 Tailscale。
- 后台通知会测三种情况：刚进入后台、75 秒后（安卓通常在一分钟左右冻结 App），以及模拟的深度休眠。
- 真实摄像头扫码、厂商的省电限制和移动网络，仍要用真手机确认。

## 其他说明

- 浏览器联调默认使用 `/usr/bin/google-chrome`，可用 `CHROME` 指定本机 Chromium。
- Android 构建需要 JDK 17 或更高版本、Android SDK Platform 35、Build Tools 35.0.0、zip 和 OpenSSL。设置 `ANDROID_HOME` 后运行。
- 首次构建会在 `~/.local/share/connect-signing/` 生成签名密钥，请妥善备份，不要上传到仓库。覆盖安装需要同一个签名，所以自己构建的 APK 不能覆盖别人发布的版本，要先卸载。
- 发布新版：把 `package.json`、`package-lock.json` 和 `android/AndroidManifest.xml` 改成同一版本号，`versionCode` 加 1，运行 `npm run release`，得到 `dist/PocketReins-版本号.zip`，再把它和 `dist/PocketReins-版本号.apk` 一起上传到 GitHub Releases。`dist/` 不进入仓库。电脑端启动时读取 `dist/latest.json`，把其中的 APK 提供给手机。
