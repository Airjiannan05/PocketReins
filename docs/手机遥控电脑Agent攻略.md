# 用手机指挥电脑上的 Codex 和 Antigravity：从微信到自己的 App

Codex 和 Antigravity 这类编程 Agent 跑一个任务常常要好几分钟，中途还会停下来问：「可以运行这条命令吗？」人一离开电脑，任务就卡在那里。

这篇攻略介绍怎么用手机接管：发任务、看进度、审批命令、收发文件。不需要云服务器，也不需要公网 IP。

![App 的审批、回复和功能面板](images/app.png)

*左：审批一条命令。中：查看结果。右：功能面板。图中为示例数据。*

## 两种方案怎么选

| | 微信机器人 | 手机 App + Tailscale |
| --- | --- | --- |
| 准备工作 | 扫一次码 | 两台设备装 Tailscale，手机装 APK |
| 操作方式 | 发文字命令 | 按钮和列表 |
| 内容经过谁 | 腾讯的服务器 | 只有手机和电脑，端到端加密 |
| 后台提醒 | 可靠一些 | App 可能被系统杀掉 |

我最后把两者合在一起：**App 负责操作，微信只负责提醒**。微信提醒里只有任务状态、项目名和 Agent 名，不含任务内容。

不管哪种方案，任务内容都会发给 Agent 背后的模型服务，这一点和直接在电脑上使用相同。

## 它是怎么工作的

```text
手机 App ──Tailscale 加密网络──▶ 电脑上的 PocketReins ──▶ Codex / Antigravity
                                      │
                                      └──▶ 微信提醒（可选）
```

- PocketReins 在电脑上只监听本机端口，外面无法直接访问。
- Tailscale 把你自己的设备连成一个私有网络，并提供 HTTPS 入口。
- App 还要扫码配对。别的设备就算进了你的 Tailscale 网络，没有配对密钥也操作不了。

一条消息的完整过程是这样的：

![一条消息从手机 App 经过 PocketReins 到达 Agent，再返回手机的过程](images/message-flow.png)

很多人会好奇，PocketReins 是怎么把消息交给 Agent 的？它不模拟键盘，也不操作桌面版窗口，而是在后台启动 Agent 的命令行程序，往它的标准输入写一行 JSON，再从标准输出读取进展。Codex 收到的消息大致是这样（有简化）：

```json
{"id":5,"method":"turn/start","params":{"threadId":"会话ID","input":[{"type":"text","text":"总结最近的改动"}]}}
```

审批的方向正好相反：Agent 想运行命令时，先向 PocketReins 发请求，然后停下来等。你在手机上点了「允许」，它才继续。

## 准备

- 一台 Linux 电脑，Node.js 22.16 以上。本文在 Ubuntu 上完成。
- 已登录的 Codex CLI，或 Antigravity 自带的 `agy`（1.6.4 以上），有一个就行。
- 一台 Android 9 以上的手机。
- 一个 Tailscale 账号。

## 第一步：安装 PocketReins

项目地址：[Airjiannan05/PocketReins](https://github.com/Airjiannan05/PocketReins)

下载后进入目录，安装依赖：

```bash
cd PocketReins
npm ci --ignore-scripts --no-fund --no-audit
```

## 第二步：连接 Tailscale

先在电脑上[安装 Tailscale](https://tailscale.com/download)，然后**一条一条**运行：

```bash
sudo tailscale up
```

它会给出一个登录链接，用浏览器打开并登录。成功后再运行：

```bash
sudo tailscale serve --bg 8766
```

如果提示需要开启 HTTPS，打开它给的链接确认，再运行一次。这个设置重启后仍然有效。

最后在手机上安装 Tailscale，登录**同一个账号**，打开连接开关。

> 不要对这个端口使用 `tailscale funnel`，它会把入口公开到互联网。另外，开启 HTTPS 后，电脑的 `ts.net` 名称会出现在公开的证书记录里，电脑名不要包含隐私信息。

## 第三步：安装 App 并配对

把 `dist/` 目录里的 `PocketReins-版本号.apk` 传到手机安装。然后在电脑上启动，`--project` 后面写允许手机操作的目录，可以写多个：

```bash
./pocketreins app --project ~/Projects/website --project ~/Projects/notes
```

终端会显示一个二维码。打开 App，点「扫描配对码」，核对地址是自己的电脑，再点「确认配对」。二维码 5 分钟内有效，过期后加 `--pair` 重新启动。

以后只需要运行 `./pocketreins app`，项目和配对都会沿用。使用期间电脑不能休眠。

不想一直开着终端，可以按 Ctrl+C 停止后运行 `./pocketreins service install`，它会在后台运行，以后登录电脑就自动启动。想以后直接在手机上添加项目，就加上放项目的目录：`./pocketreins service install --allow ~/Projects`。

## 第四步：打开微信提醒（可选）

第一次启动时加上 `--login`：

```bash
./pocketreins app --login
```

用手机微信扫终端里的二维码。之后从 App 发出的任务完成、失败或等待审批时，只要 App 不在前台，微信就会提醒你。

微信会限制机器人的发送频率。提醒没有及时到时，给机器人发一条消息，积压的提醒会补发。

## 日常使用

- **审批**：弹出的卡片会显示完整命令。「本次会话都允许」之后不再询问，看清楚再点。
- **排队**：任务运行时可以继续发消息，最多排 5 条。
- **切换**：项目、Agent、会话、权限模式和模型都是点选，切换会话后会显示历史。
- **文件**：点 **+** 发图片或文件，每个不超过 50 MB。想从电脑拿文件，直接说「把编译好的 PDF 发给我」。
- **功能面板**：点输入框旁的「功能」，可以看任务状态、历史记录、模型剩余额度，浏览各个项目的文件（最近修改的排在最前），调整思考强度，压缩太长的对话。
- **改坏了**：点回复下方的「看改动」，打开文件看改了哪几行，不满意就点「撤销这个文件的改动」，撤销前的内容会备份 30 天。没有用 git 的项目，先点「开始记录改动」。
- **从别的 App 发过来**：在相册、浏览器或文件管理器里点「分享」，选 PocketReins，内容会先放进输入框。
- **公式**：回复里的 LaTeX 公式会直接排版显示，适合看论文和推导。
- **权限模式**：平时用「逐次询问」。「跳过审批」会让 Agent 不经确认执行任何命令，用完记得切回来。

手机丢了怎么办？先在电脑上停止程序，再运行 `./pocketreins app --unpair` 撤销授权。用过微信的话，再运行 `./pocketreins wechat --logout`。

## 踩过的坑

### `tailscale up` 输完密码就不动了

如果电脑上开着 Clash 一类代理的虚拟网卡（TUN）模式，很可能是它的问题。代理会给域名分配一个 `198.18.x.x` 的虚拟 IP，而 Tailscale 的流量会绕开虚拟网卡，所以永远连不上。

用下面的命令确认，结果以 `198.18.` 开头就是这种情况：

```bash
getent ahostsv4 controlplane.tailscale.com
```

解决办法是让 Tailscale 走本地代理，端口换成你自己的：

```bash
echo 'HTTPS_PROXY=http://127.0.0.1:7890' | sudo tee -a /etc/default/tailscaled
sudo systemctl restart tailscaled
sudo tailscale up
```

之后代理要保持运行。

### 手机上不能同时开代理和 Tailscale

安卓同一时间只允许一个 VPN，代理 App 和 Tailscale 会互相挤掉。使用 App 时要先切换到 Tailscale。

### 桌面版 Antigravity 里看不到手机上的对话

桌面版和命令行各有一个对话库，互不相通。手机上的任务由命令行执行，所以文件改了，桌面版却没有这次对话。

我试过让两边共用一个对话库，结果发现两个进程先后写同一个对话时，**后写的一方会覆盖另一方的那一轮**。最后还是让手机使用命令行自己的对话库。同理，也不要在电脑和手机上同时操作同一个会话。

### 提示 `Your workspace is out of credits`

这是 Codex 账号所在的工作区额度用完了，不是连接问题。换账号、等额度恢复，或者先切到另一个 Agent。

## 让手机 App 跟着新版本一起更新

电脑端和 App 要一起发布，版本号保持一致。这样出了问题，一看版本就知道两边是否匹配。

### 使用者：更新电脑，手机跟着更新

1. 在电脑上停止 PocketReins，换成新版发布包，运行 `npm ci --ignore-scripts --no-fund --no-audit`，再启动 `./pocketreins app`。配对和设置存在用户目录里，不会丢。
2. 打开手机 App，顶部会出现「App 有新版本」。点它，再点「下载并安装」。
3. 第一次需要在系统里允许 PocketReins「安装未知应用」，返回后再点一次更新。
4. 安装时 App 会关闭，完成后重新打开。

安装包从你自己的电脑经加密连接下载，不依赖应用商店。App 会核对 SHA-256，安卓系统会检查签名，签名不同的安装包装不上。

从 Android 12 起，满足[系统规定的条件](https://developer.android.com/reference/android/content/pm/PackageInstaller.SessionParams#setRequireUserAction%28int%29)时，更新可以省去确认，但系统仍可能要求确认，所以不要当作完全静默的更新。

App 内更新从 2.2.0 开始支持。更早的版本需要手动安装一次最新的 APK。

### 发布者：每次发版做四件事

1. **改版本号**。`package.json`、`package-lock.json` 和 `android/AndroidManifest.xml` 里的 `versionName` 写成同一个版本，`versionCode` 每次加 1。安卓靠 `versionCode` 判断新旧，忘了加，手机就不会提示更新。
2. **打包**。需要 JDK、Android SDK Platform 35 和 Build Tools 35.0.0：
   ```bash
   npm run release
   ```
   它会运行单元测试、构建 APK，并生成 `dist/PocketReins-版本号.zip`，里面有电脑端代码和配套的 APK。
3. **测试**。运行 `npm run test:app`，再用上一版 App 在真手机上更新一次。
4. **发布**。把这个 zip 放进 Release。只下载源码的用户没有 APK，手机不会收到更新提示。

> **签名密钥一定要备份，也不要上传。** 它在 `~/.local/share/connect-signing/`，第一次打包时自动生成。安卓只允许用相同签名的 APK 覆盖安装。密钥丢了，所有用户都只能卸载重装；密钥泄露了，别人就能做出可以覆盖你 App 的安装包。

备份密钥时先加密，会要求你设置一个密码：

```bash
tar czf - -C ~/.local/share connect-signing | gpg -c --cipher-algo AES256 -o ~/connect-signing-backup.tar.gz.gpg
```

把生成的文件存到另一台设备或 U 盘，密码记在密码管理器里。换电脑时这样还原：

```bash
mkdir -p ~/.local/share
gpg -d connect-signing-backup.tar.gz.gpg | tar xzf - -C ~/.local/share
```

## 最后

微信机器人部分的交互方式参考了 [cc-connect](https://github.com/chenhg5/cc-connect)。如果你只想用聊天软件控制 Agent，它支持的平台更多，可以直接试试。
