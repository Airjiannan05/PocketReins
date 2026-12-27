![PocketReins：你的编程 Agent，装进口袋](docs/images/hero.zh.png)

**简体中文** · [English](README.en.md)

# PocketReins

PocketReins（口袋里的缰绳）让你用手机指挥电脑上的 [Codex](https://developers.openai.com/codex/) 和 Antigravity。出门时也能派任务、看进度、批准命令，回到电脑前接着同一个会话继续做。

- **手机 App**：审批、停止、切换项目和会话都是点按钮，还能收发文件、查看公式和剩余额度。
- **微信**：扫码就能用，也可以只当提醒。
- **不用自己的服务器**：手机和电脑通过 Tailscale 相连，消息再用配对密钥端到端加密。
- **用你现有的账号**：Agent 在你的电脑上运行，用你已登录的账号和额度。

![App 的审批、回复和功能面板](docs/images/app.png)

## 快速开始

**需要准备**

- 一台 Linux 电脑，装有 Node.js 22.16 以上，并已登录 `codex` 或 `agy` 1.6.4 以上（Antigravity 桌面版自带）。
- 一部 Android 9 以上的手机。iPhone 没有 App，可以用[微信](#只用微信)。

**1. 安装依赖**

从 [Releases](../../releases) 下载并解压发布包，在 PocketReins 目录运行：

```bash
npm ci --ignore-scripts --no-fund --no-audit
```

**2. 连接 Tailscale**

电脑和手机都[安装 Tailscale](https://tailscale.com/download)，登录同一个账号。然后在电脑上运行：

```bash
sudo tailscale up
sudo tailscale serve --bg 8766
```

第二条如果提示开启 HTTPS，打开它给的链接确认，再运行一次。这一步只需做一次。

**3. 安装 App**

用手机打开 [Releases](../../releases/latest)，下载 `PocketReins-版本号.apk` 并安装。发布包的 `dist/` 里也有同一个文件，可以传到手机安装。

**4. 启动并配对**

```bash
./pocketreins app --project ~/Projects/项目A --project ~/Projects/项目B
```

用 App 扫描终端里的二维码，核对地址后确认。二维码 5 分钟内有效。

以后只需运行 `./pocketreins app`，项目和配对都会保留。使用期间，电脑不能休眠。

**5. 在后台运行（可选）**

不想一直开着终端，可以在配对后按 Ctrl+C 停止，再运行：

```bash
./pocketreins service install
```

之后可以关闭终端，每次登录电脑时会自动启动。

## 使用说明

### 手机 App

| 想做什么 | 怎么操作 |
| --- | --- |
| 派任务 | 直接输入。任务运行时可以继续发，最多排队 5 条 |
| 审批 | 卡片会显示完整命令，点「允许」「拒绝」或「本次会话都允许」 |
| 切换 | 顶部切换项目、Agent、权限模式和模型，「会话」里切换对话 |
| 发图片和文件 | 点 **+**，一条消息最多 10 个，每个不超过 50 MB |
| 拿电脑上的文件 | 直接说「把编译好的 PDF 发给我」，或在「功能」→「项目文件」里找 |
| 看进度、历史和用量 | 点「功能」 |
| 看 Agent 改了哪几行 | 点回复下方的「看改动」，或「功能」→「代码改动」。项目需要用 git 管理 |
| 让两个 Agent 一起讨论 | 点输入框旁的「圆桌」，见下文 |
| 撤销某个文件的改动 | 在「代码改动」里点开文件，点「撤销这个文件的改动」 |
| 添加或移除项目 | 点顶部的项目名，见下文 |
| 把别的 App 里的图片、文件、网页发过来 | 在那个 App 里点「分享」，选 PocketReins。内容会先放进输入框，你点发送才会发出 |
| 深色模式 | 「设置」→「外观」，默认跟随手机 |
| 切换语言 | 在首页底部或「设置」里选「中文」或「English」，默认跟随手机 |
| 省上下文 | 「功能」→「压缩上下文」，会用掉一些额度 |

**权限模式**

| 模式 | 效果 |
| --- | --- |
| 逐次询问（默认） | 敏感操作先问你 |
| 自动改文件 | 自动接受项目内的文件编辑 |
| 只分析 | 不修改文件 |
| 跳过审批 | 不经确认执行任何命令，用完请切回来 |

**代码改动**

![代码改动：文件列表、论文逐词对比和代码逐行对比](docs/images/changes.png)

列出还没提交的改动和最近几次提交，点开文件看具体改了什么。论文和文档默认逐词对比，代码默认逐行对比，可以切换。

![深色模式下的回复、代码改动和撤销确认](docs/images/undo.png)

- **撤销**：文件会回到上次提交时的样子，也包括你自己还没提交的修改。撤销前的内容会备份 30 天（每个项目最多 50 份），可以在「撤销过的改动」里找回。Agent 正在这个项目里工作时不能撤销。
- **没有用 git 的项目**：点「开始记录改动」，确认后会建立 git 记录，把现在的样子作为起点。只记录代码和文字，图片、PDF、数据、超过 1 MB 的文件和名称像密码的文件不记录，也不能撤销。记录只留在电脑上。
- **里面还有 git 文件夹的项目**：会直接打开那个文件夹的改动，有多个时可以选。

**添加项目**

先在电脑上指定可以从哪个目录添加，只需要一次：

```bash
./pocketreins service install --allow ~/Projects
```

之后点顶部的项目名，再点「添加项目」，就能选这个目录里的文件夹。看不到隐藏文件夹和其他位置的文件夹，也不能指定整个主目录。不在后台运行时，把 `--allow ~/Projects` 加在 `./pocketreins app` 后面。移除项目只是从手机上移除，文件和对话都会保留。

**通知**

App 在后台时会保持连接，任务结束、需要你确认或圆桌讨论完时弹出系统通知，通知里不显示内容。通知栏会一直有一条「已连接」，这是安卓的要求，不需要时可以在「设置」→「后台连接」里关闭。

**圆桌会议**

![像素风的圆桌会议：提问、讨论和总结](docs/images/table.png)

你、Codex 和 Antigravity 围着当前项目讨论，第三个 Agent 的座位先空着。每个人的发言都是桌面上的一张卡片，所有人都能看到。

1. 提出问题。第一轮大家同时写，互相看不到，避免被带偏。
2. 点「再来一轮」，他们会读桌上的新卡片并轮流回应。你可以随时插话，也可以点人物只问其中一位。点「连续讨论」可以一次进行 2 或 3 轮，到数就停。
3. 点「总结」，选一位写下结论、共识、分歧和下一步。
4. 点「交给 Codex 去做」，总结会填进普通对话的输入框，你确认后再发送。

点输入框旁的 **+** 可以把图片或文件放到桌面上，大家都能看到。总结下方的「保存记录」会把整场会议存成 Markdown 文件，可以存到手机或项目文件夹。

点右上角的设置，可以给每个座位单独选模型和思考强度，默认和普通对话一样。卡片下方会注明用的是哪个模型。

会议以只读方式进行，Agent 提出的命令一律拒绝。每一轮会用掉每位 Agent 一次对话的额度，最多连续 3 轮，有人没能发言时会提前停下。每个项目保留最近 10 次会议。

**微信提醒**：启动时加一次 `--login`，扫码登录微信。之后 App 不在前台时，任务完成、失败或需要确认都会在微信里提醒你，提醒不含任务内容。

### 只用微信

```bash
./pocketreins wechat --project ~/Projects/项目A
```

用手机微信扫终端里的二维码，再给机器人发「菜单」或直接发任务。需要审批时，回复「允许」「拒绝」或「允许所有」。

<details>
<summary>全部微信命令</summary>

| 命令 | 作用 |
| --- | --- |
| `菜单` `/menu` `/help` | 常用命令，全部命令 |
| `/status` `/stop` | 看进度，停止任务并清空排队 |
| `/new` `/list` `/switch 2` `/current` | 新建、列出、切换、查看会话 |
| `/history 5` | 看最近几轮对话，最多 10 轮，不消耗额度 |
| `/usage` `/compact` | 看用量，压缩上下文 |
| `/mode default\|edit\|plan\|yolo` | 逐次询问、自动改文件、只分析、跳过审批 |
| `/model` `/agent codex\|antigravity` | 切换模型和 Agent |
| `/dir 2` `/dir 子目录` `/dir -` | 切换项目，只能进入允许的目录 |
| `/send 路径` | 把项目里的文件发到微信 |

- 审批要求整条消息就是那个词，「好的，但是先别删」不算同意。
- 图片会等你的下一条文字，60 秒内没有就单独处理。
- 微信限制发送频率时，剩下的内容会在你发来下一条消息后补发。
- 电脑端没有运行时发的指令不会补执行，需要重新发送。
- 在微信里回复「允许」来审批 App 发起的任务时，会先显示完整命令，再回复一次才生效。
- 回复里的 IP 地址默认遮盖，启动时加 `--show-ip` 可以关闭。设置了 `HTTPS_PROXY` 时，微信流量经过该代理，加上 `CONNECT_REQUIRE_PROXY=1` 则没有代理就不连接。

</details>

### 启动参数

| 命令 | 作用 |
| --- | --- |
| `./pocketreins app` | 启动 App 和已登录的微信。旧命令 `./connect` 仍可使用。不要再同时运行 `./pocketreins wechat` |
| `./pocketreins service install` | 在后台运行，登录电脑后自动启动。需要带 systemd 的 Linux |
| `./pocketreins service status` | 查看是否在运行，有没有任务 |
| `./pocketreins service restart` | 等任务结束后重启。`stop`、`start`、`logs`、`uninstall` 分别是停止、启动、看日志和取消后台运行 |
| `--project 目录` | 允许手机使用的目录，可以写多个，会替换上次的列表 |
| `--allow 目录` | 允许从手机添加这个目录里的项目，`--allow none` 取消。`app` 和 `service install` 都可以用 |
| `--pair` | 撤销旧手机，重新配对 |
| `--unpair` | 撤销手机的授权并退出 |
| `--login` / `./pocketreins wechat --logout` | 登录微信 / 删除微信登录信息 |

### 更新

换成新版发布包，重新安装依赖，再重启电脑端：在终端运行的，按 Ctrl+C 后重新启动；在后台运行的，在新版目录里运行 `./pocketreins service install`，它会等任务结束再换成新版。App 连上后会提示新版本，点一下就能更新，配对会保留。2.1.0 及更早的 App 需要手动安装一次。

## 原理

![一条消息从手机 App 经过 PocketReins 到达 Agent，再返回手机的过程](docs/images/message-flow.png)

1. **手机到电脑**：PocketReins 只监听电脑的本机端口，由 Tailscale 提供 HTTPS 入口，只有你网络里的设备能到达。
2. **电脑到 Agent**：PocketReins 在后台启动 Agent 的命令行程序，通过标准输入输出收发 JSON。它不模拟键盘，也不操作桌面版窗口。
3. **审批**：Agent 要执行敏感操作时先发来请求，然后停下来等。你在手机上点了「允许」，它才继续。
4. **文件**：先存到电脑，再把路径告诉 Agent，由它自己读取。

只用微信时，手机和电脑之间改为经过腾讯的服务器，也不显示实时步骤。

## 协议

### 手机 ↔ PocketReins

连接地址是 `wss://电脑名.ts.net/app`。

- **配对**：二维码内容以 `C3.` 开头，包含地址、临时公钥、一次性密钥和过期时间。双方用 P-256 ECDH 和 HKDF-SHA-256 得出长期密钥，手机证明自己持有该密钥后，电脑才保存配对。
- **加密**：每条消息用 AES-256-GCM 加密，两个方向使用不同的密钥。时间相差超过 90 秒或重复的消息会被拒绝。
- **消息**：手机发出带 `id` 和 `op` 的请求，电脑用 `ack` 回应，并主动推送最新状态。下面是解密后的示例（有简化）：

```json
{"id":"a1","op":"send","text":"修好首页排版","view":{"dir":"/home/me/website","agent":"codex"}}
{"ack":"a1","state":{"busy":{"step":"读取文件"},"queue":[]}}
```

- **文件**：每块 256 KB，按顺序传输。

### PocketReins ↔ Agent

| 操作 | Codex（`codex app-server`） | Antigravity（`agy acp`） |
| --- | --- | --- |
| 新建会话 | `thread/start` | `session/new` |
| 继续会话 | `thread/resume` | `session/resume` |
| 发送任务 | `turn/start` | `session/prompt` |
| 停止 | `turn/interrupt` | `session/cancel` |
| 请求审批 | `item/…/requestApproval` | `session/request_permission` |

两者都是每行一条 JSON-RPC 消息。Antigravity 使用 [Agent Client Protocol](https://agentclientprotocol.com)。实现见 [sessions.js](bridge/wechat/sessions.js) 和 [protocol.js](ui/protocol.js)。

## 注意事项

**安全**

- 能操作你手机的人，就能操作你允许的项目，用了 `--allow` 时还包括那个目录里的其他项目。手机丢失时，先停止电脑端，再运行 `./pocketreins app --unpair`。用过微信的话，再运行 `./pocketreins wechat --logout`，并在微信里删除机器人。
- 不要对 8766 端口使用 `tailscale funnel`，那会把入口公开到互联网。PocketReins 检测到时会拒绝启动。
- 已在电脑上预先允许的操作不会再问你。「只分析」等模式由 Agent 自己执行，不等于系统级隔离。
- 加密使用标准算法，但没有经过独立的安全审计。

**隐私**

- 任务内容会发给 Agent 背后的模型服务，和直接在电脑上使用相同。
- 用微信发任务，或在 App 里点「发到微信」，内容会经过腾讯的服务器，腾讯也能看到电脑或代理的出口 IP。敏感项目请只用 App。
- 开启 Tailscale HTTPS 后，电脑的 `ts.net` 名称会出现在公开的证书记录里。
- 配对和登录信息保存在 `~/.local/share/connect-pocket/`。收到的文件也在里面，7 天后在下次启动时清理。

**使用限制**

- 有些手机的省电功能仍会关闭后台的 App。收不到通知时，请在系统设置里允许 PocketReins 在后台运行。从最近任务里划掉 App 后也不会再弹通知。电脑上的任务不受影响，需要更可靠的提醒时，请登录微信。
- 后台运行时，重新配对或用 `--project` 重设项目列表，要先运行 `./pocketreins service stop`，再用 `./pocketreins app --project …` 或 `--pair` 启动一次，按 Ctrl+C 后运行 `./pocketreins service start`。换了代理或 Node.js 的位置后，重新运行一次 `./pocketreins service install`。
- Antigravity 用的是命令行的对话库，看不到桌面版里的对话。
- 不要在电脑和手机上同时往同一个会话发消息。
- 停止任务不会撤回已经写入的改动。可以在「代码改动」里逐个文件撤销，重要项目请先用 git 提交。
- Tailscale 会占用安卓的 VPN 位置，不能和其他 VPN 或代理 App 同时开。

**`tailscale up` 一直没有反应？** 电脑上的 Clash 类代理开了虚拟网卡（TUN）时会这样。在 `/etc/default/tailscaled` 末尾加一行 `HTTPS_PROXY=http://127.0.0.1:7890`（换成你的代理端口），再运行 `sudo systemctl restart tailscaled` 后重试。

## 更多文档

- [手机遥控电脑 Agent 攻略](docs/手机遥控电脑Agent攻略.md)：从零开始的完整过程和踩过的坑
- [测试与构建](docs/development.md) · [验证记录](VERIFICATION.md)

微信的交互方式参考了 [cc-connect](https://github.com/chenhg5/cc-connect)，手机和电脑的分工参考了 [Happy](https://github.com/slopus/happy)，代码为独立实现。公式由 [KaTeX](https://katex.org) 渲染。

## 许可证

[MIT](LICENSE)。App 内置的 [KaTeX](https://github.com/KaTeX/KaTeX) 使用 MIT 许可证，[jsQR](https://github.com/cozmo/jsQR) 使用 Apache-2.0 许可证，许可证全文已随 APK 打包。
