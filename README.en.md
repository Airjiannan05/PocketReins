![PocketReins: your coding agents, in your pocket](docs/images/hero.en.png)

[简体中文](README.md) · **English**

# PocketReins

PocketReins lets you run [Codex](https://developers.openai.com/codex/) and Antigravity on your computer from your phone. Send tasks, watch progress and approve commands while you are out, then pick up the same session when you are back at your desk.

- **Phone app**: approve, stop, and switch projects or sessions with a tap. You can also exchange files, read rendered math and check your remaining quota.
- **WeChat**: scan a code and start, or use it only for reminders.
- **No server of your own**: phone and computer connect through Tailscale, and messages are also end-to-end encrypted with a pairing key.
- **Your existing accounts**: agents run on your computer with the accounts and quota you already have.

> The app is available in English and Chinese. It follows your phone's language, and you can change it on the first screen or in Settings. The WeChat bot and the terminal output are in Chinese only.

![Approval card, answer and tools panel in the app](docs/images/app.en.png)

## Quick start

**You need**

- A Linux computer with Node.js 22.16 or later, signed in to `codex` or to `agy` 1.6.4 or later (included with the Antigravity desktop app).
- A phone with Android 9 or later. There is no iPhone app, but you can use [WeChat](#wechat-only).

**1. Install dependencies**

Download the release package from [Releases](../../releases) and unpack it, then run this in the PocketReins folder:

```bash
npm ci --ignore-scripts --no-fund --no-audit
```

**2. Set up Tailscale**

[Install Tailscale](https://tailscale.com/download) on both the computer and the phone, and sign in to the same account. Then run on the computer:

```bash
sudo tailscale up
sudo tailscale serve --bg 8766
```

If the second command asks you to enable HTTPS, open the link it prints, confirm, and run it again. You only do this once.

**3. Install the app**

On your phone, open [Releases](../../releases/latest), download `PocketReins-<version>.apk` and install it. The same file is in the `dist/` folder of the release package.

**4. Start and pair**

```bash
./pocketreins app --project ~/Projects/project-a --project ~/Projects/project-b
```

In the app, tap **Scan pairing code** and scan the QR code in the terminal. Check the address, then confirm. The code is valid for 5 minutes.

From then on, just run `./pocketreins app`. Projects and pairing are kept. Keep the computer awake.

**5. Run in the background (optional)**

To avoid keeping a terminal open, press Ctrl+C after pairing and run:

```bash
./pocketreins service install
```

You can then close the terminal. It starts whenever you log in to the computer.

## Usage

### Phone app

| To do this | Do that |
| --- | --- |
| Send a task | Type it. You can queue up to 5 more while one is running |
| Approve | The card shows the full command. Tap **Allow**, **Deny** or **Allow all in this session** |
| Switch | Change project, agent, permission mode and model at the top. Change conversation under **Sessions** |
| Send pictures and files | Tap **+**. Up to 10 per message, 50 MB each |
| Get a file from the computer | Ask for it, for example "send me the compiled PDF", or browse **Tools → Files** |
| See progress, history and usage | Tap **Tools** |
| See which lines an agent changed | Tap **Changes** below the reply, or **Tools → Changes**. The project needs git |
| Let both agents discuss | Tap **Table** next to the input box, see below |
| Undo the changes to a file | Open the file under **Changes** and tap **Undo changes to this file** |
| Add or remove projects | Tap the project name at the top, see below |
| Send pictures, files or web pages from other apps | Tap **Share** there and choose PocketReins. It goes into the input box first, and you decide when to send it |
| Dark mode | **Settings → Appearance**. Follows your phone by default |
| Change the language | Choose 中文 or English on the first screen or in Settings |
| Free up context | **Tools → Compact**. This uses some quota |

**Permission modes**

| Mode | Effect |
| --- | --- |
| Ask first (default) | Asks before sensitive actions |
| Auto-edit | Accepts file edits inside the project |
| Analyze only | Does not change files |
| Skip approvals | Runs any command without asking. Switch back when you are done |

**Changes**

![Changes: the list of files, a paper compared by word and code compared by line](docs/images/changes.png)

Lists what is not committed yet and the last few commits. Tap a file to see what changed. Papers and documents are compared by word, code by line, and you can switch.

![An answer, the changes and the question before undoing them, in dark mode](docs/images/undo.png)

- **Undo**: the file goes back to the last commit, which includes changes of your own that you have not committed. What was there before is kept for 30 days (up to 50 per project), and you can get it back under **Undone changes**. You cannot undo while an agent is working in the project.
- **Projects without git**: tap **Start tracking changes**. After you confirm, this sets up git with the current state as the starting point. Only code and text are tracked. Pictures, PDFs, data, files over 1 MB and files named like passwords are not, and cannot be undone. The record stays on your computer.
- **Projects with git folders inside**: the changes of that folder open directly. If there are several, you can choose.

**Adding projects**

First choose on the computer where projects may come from. You need to do this only once:

```bash
./pocketreins service install --allow ~/Projects
```

Then tap the project name at the top and **Add a project** to choose a folder in there. Hidden folders and folders elsewhere are not shown, and you cannot allow your whole home folder. If you do not use the background service, add `--allow ~/Projects` to `./pocketreins app` instead. Removing a project only takes it off the list. Files and conversations stay.

**Notifications**

The app stays connected in the background and notifies you when a task ends, something needs your approval or a round table is done. Notifications show no content. Android requires a lasting "Connected" notification for this. Turn it off in **Settings → Stay connected** if you do not need it.

**Round table**

![The round table in pixel art: a question, the discussion and the minutes](docs/images/table.png)

You, Codex and Antigravity discuss the current project. The seat for a third agent is still empty. Whatever anyone says becomes a card on the table that everybody reads.

1. Ask a question. In the first round all write at the same time without seeing each other, so nobody is swayed.
2. Tap **Another round**: they read the new cards and respond in turn. You can speak at any time, or tap a figure to ask only that one. Tap **Keep going** for 2 or 3 rounds in a row.
3. Tap **Sum up** and choose who writes the conclusion, agreements, disagreements and next steps.
4. Tap **Hand to Codex**: the minutes go into the input box of the normal conversation, and you send them when you are ready.

The settings icon at the top gives each seat its own model and thinking level. By default they are the same as in the normal conversation. Each card notes the model it was written with.

Tap **+** next to the input to put pictures or files on the table for everybody. **Save** below the minutes keeps the whole meeting as a Markdown file, on your phone or in the project folder.

Meetings are read-only, and every command an agent asks for is refused. Each round uses one turn of every agent's quota, with at most 3 rounds in a row. They end early if someone could not speak. Each project keeps its last 10 meetings.

**WeChat reminders**: start once with `--login` and scan the code with WeChat. When the app is in the background, you then get a WeChat reminder whenever a task finishes, fails or needs approval. Reminders contain no task content.

### WeChat only

```bash
./pocketreins wechat --project ~/Projects/project-a
```

Scan the code in the terminal with WeChat, then send the bot `/menu` or a task. When it asks for approval, reply 允许 (allow), 拒绝 (deny) or 允许所有 (allow all).

<details>
<summary>All WeChat commands</summary>

| Command | Purpose |
| --- | --- |
| `/menu` `/help` | Common commands, all commands |
| `/status` `/stop` | Show progress, stop the task and clear the queue |
| `/new` `/list` `/switch 2` `/current` | Start, list, switch and show sessions |
| `/history 5` | Show recent turns, up to 10, without using quota |
| `/usage` `/compact` | Show usage, compact the context |
| `/mode default\|edit\|plan\|yolo` | Ask first, auto-edit, analyze only, skip approvals |
| `/model` `/agent codex\|antigravity` | Change model and agent |
| `/dir 2` `/dir subfolder` `/dir -` | Change project, within the allowed folders |
| `/send path` | Send a project file to WeChat |

- An approval must be the whole message. "OK, but don't delete it yet" does not count.
- A picture waits for your next text message. After 60 seconds without one, it is handled on its own.
- If WeChat limits the sending rate, the rest arrives after your next message.
- Commands sent while the computer side is not running are not carried out later. Send them again.
- If you reply 允许 (allow) in WeChat to a task started in the app, the full command is shown first. Reply once more to confirm.
- IP addresses in answers are masked unless you start with `--show-ip`. If `HTTPS_PROXY` is set, WeChat traffic uses that proxy. With `CONNECT_REQUIRE_PROXY=1`, PocketReins does not connect without one.

</details>

### Command line

| Command | Purpose |
| --- | --- |
| `./pocketreins app` | Start the app side, plus WeChat if signed in. Do not run `./pocketreins wechat` at the same time. The old `./connect` command still works |
| `--project folder` | A folder the phone may use. Repeat for more. Replaces the previous list |
| `--allow folder` | Lets the phone add projects from this folder. `--allow none` takes that back. Works with `app` and `service install` |
| `--pair` | Revoke the old phone and pair again |
| `--unpair` | Revoke the phone and exit |
| `./pocketreins service install` | Run in the background and start at login. Needs Linux with systemd |
| `./pocketreins service status` | Show whether it runs and has tasks |
| `./pocketreins service restart` | Restart once all tasks are done. There are also `stop`, `start`, `logs` and `uninstall` |
| `--login` / `./pocketreins wechat --logout` | Sign in to WeChat / delete the WeChat sign-in |

### Updating

Replace the program with the new release, reinstall the dependencies and restart the computer side. In a terminal, press Ctrl+C and start it again. In the background, run `./pocketreins service install` in the folder of the new version. It waits for running tasks and then switches over. Once connected, the app offers the new version. Tap to update, and the pairing is kept. App 2.1.0 and earlier must be updated by hand once.

## How it works

![How a message travels from the phone app through PocketReins to the agent and back](docs/images/message-flow.en.png)

1. **Phone to computer**: PocketReins listens only on a local port. Tailscale provides the HTTPS entry, which only devices in your network can reach.
2. **Computer to agent**: PocketReins starts the agent's command-line program in the background and exchanges JSON over stdin and stdout. It does not simulate typing or control the desktop app.
3. **Approval**: before a sensitive action, the agent sends a request and waits. It continues only after you allow it on the phone.
4. **Files**: files are saved on the computer first. The agent gets the path and reads them itself.

With WeChat only, traffic between phone and computer goes through Tencent's servers instead, and live steps are not shown.

## Protocol

### Phone ↔ PocketReins

The app connects to `wss://your-computer.ts.net/app`.

- **Pairing**: the QR code starts with `C3.` and holds the address, a temporary public key, a one-time secret and an expiry time. Both sides derive a long-term key with P-256 ECDH and HKDF-SHA-256. The computer saves the pairing only after the phone proves that it holds the key.
- **Encryption**: every message is sealed with AES-256-GCM, with a different key for each direction. Messages that are repeated or more than 90 seconds off are rejected.
- **Messages**: the phone sends requests with an `id` and an `op`. The computer answers with `ack` and also pushes its latest state. Decrypted and simplified, that looks like this:

```json
{"id":"a1","op":"send","text":"Fix the home page layout","view":{"dir":"/home/me/website","agent":"codex"}}
{"ack":"a1","state":{"busy":{"step":"读取文件"},"queue":[]}}
```

- **Files**: sent in order, in pieces of 256 KB.

### PocketReins ↔ agent

| Action | Codex (`codex app-server`) | Antigravity (`agy acp`) |
| --- | --- | --- |
| New session | `thread/start` | `session/new` |
| Resume session | `thread/resume` | `session/resume` |
| Send task | `turn/start` | `session/prompt` |
| Stop | `turn/interrupt` | `session/cancel` |
| Ask for approval | `item/…/requestApproval` | `session/request_permission` |

Both use one JSON-RPC message per line. Antigravity speaks the [Agent Client Protocol](https://agentclientprotocol.com). See [sessions.js](bridge/wechat/sessions.js) and [protocol.js](ui/protocol.js) for the code.

## Things to know

**Security**

- Anyone who can use your phone can work on the projects you allowed. With `--allow`, that includes the other projects in that folder. If you lose it, stop the computer side and run `./pocketreins app --unpair`. If you used WeChat, also run `./pocketreins wechat --logout` and delete the bot in WeChat.
- Do not use `tailscale funnel` on port 8766. It would open the entry to the internet, and PocketReins refuses to start when it detects this.
- Actions you already allowed on the computer are not asked again. Modes such as "analyze only" are enforced by the agent and are not system-level isolation.
- The encryption uses standard algorithms, but it has not had an independent security audit.

**Privacy**

- Task content goes to the agent's model service, just as when you use the agent on the computer.
- Tasks sent through WeChat, and files you forward with **Send to WeChat**, pass through Tencent's servers, and Tencent can see the public IP address of your computer or proxy. Use only the app for sensitive projects.
- Once Tailscale HTTPS is on, your computer's `ts.net` name appears in public certificate logs.
- Pairing and sign-in data are stored in `~/.local/share/connect-pocket/`. Received files are kept there too, and are cleaned up at the first start after 7 days.

**Limits**

- The battery savers of some phones still close apps in the background. If you miss notifications, allow background activity for PocketReins in the system settings. Swiping the app away also ends its notifications. Tasks on the computer carry on. For more dependable reminders, sign in to WeChat.
- To pair again or set the whole list with `--project` while it runs in the background, run `./pocketreins service stop`, start once with `./pocketreins app --project …` or `--pair`, press Ctrl+C and run `./pocketreins service start`. After changing your proxy or the location of Node.js, run `./pocketreins service install` again.
- Antigravity uses the command-line conversation store, so conversations from the desktop app do not appear.
- Do not send messages to the same session from the computer and the phone at the same time.
- Stopping a task does not undo changes already written. You can undo them file by file under **Changes**. Commit important projects to git first.
- Tailscale takes the VPN slot on Android, so it cannot run together with another VPN or proxy app.

**`tailscale up` hangs?** This happens when a Clash-type proxy on the computer uses a virtual network adapter (TUN). Add the line `HTTPS_PROXY=http://127.0.0.1:7890` (with your proxy's port) to the end of `/etc/default/tailscaled`, run `sudo systemctl restart tailscaled` and try again.

## More documentation

These are in Chinese:

- [Step-by-step guide](docs/手机遥控电脑Agent攻略.md), including the problems we ran into
- [Testing and building](docs/development.md) · [Test records](VERIFICATION.md)

The WeChat interaction is modelled on [cc-connect](https://github.com/chenhg5/cc-connect), and the split between phone and computer on [Happy](https://github.com/slopus/happy). The code is an independent implementation. Math is rendered with [KaTeX](https://katex.org).

## License

[MIT](LICENSE). The app bundles [KaTeX](https://github.com/KaTeX/KaTeX) (MIT) and [jsQR](https://github.com/cozmo/jsQR) (Apache-2.0). Their full licenses are included in the APK.
