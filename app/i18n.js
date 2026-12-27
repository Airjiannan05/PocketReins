// The app's languages. Chinese is the source text and doubles as the key, so a missing entry shows Chinese.
// The computer always answers in Chinese: its messages are translated here too, and WeChat stays as it is.
export const languages={zh:'中文',en:'English'}
const some=(n,one,many=one+'s')=>`${n} ${Number(n)===1?one:many}`

// `{1}` stands for the first value. A function gets the values where the words depend on them.
const words={
  // Welcome and pairing
  '连接你的电脑':'Connect your computer',
  '给电脑上的 Codex 和 Antigravity 发任务，':'Send tasks to Codex and Antigravity,',
  '审批操作，随时查看进度。':'approve actions and check progress anywhere.',
  '手机和电脑都装好 Tailscale，登录同一个账号':'Install Tailscale on your phone and computer, and sign in to the same account',
  '在电脑上运行':'On the computer, run',
  '项目目录':'your-project',
  '扫描终端里的二维码':'Scan the QR code in the terminal',
  '旧版配对已停用，请扫描新版电脑端的二维码。':'Pairings from the old version no longer work. Scan the QR code from the new version on your computer.',
  '扫描配对码':'Scan pairing code',
  '手动输入配对码':'Enter pairing code',
  '输入配对码':'Enter pairing code',
  '粘贴以 C3. 开头的配对码':'Paste the code that starts with C3.',
  '下一步':'Next',
  '对准电脑终端里的二维码。扫不出来时，把终端字体调小或窗口放大。':'Point the camera at the QR code in the terminal. If it does not scan, use a smaller terminal font or a larger window.',
  '无法打开摄像头，请允许相机权限或手动输入':'Cannot open the camera. Allow camera access or enter the code by hand',
  '配对码不完整或无效':'The pairing code is incomplete or invalid',
  '电脑地址':'Computer address',
  '连接这台电脑？':'Connect to this computer?',
  '请核对这是你自己的电脑。只扫描自己终端里显示的二维码。':'Check that this is your own computer. Only scan codes shown in your own terminal.',
  '确认配对':'Pair',
  '正在配对…':'Pairing…',
  '请保持手机上的 Tailscale 已连接。':'Keep Tailscale connected on your phone.',
  '无法开始配对，请更新 Android System WebView':'Cannot start pairing. Update Android System WebView',
  '正在连接电脑…':'Connecting to your computer…',
  '请保持手机上的 Tailscale 已连接，电脑端程序正在运行。':'Keep Tailscale connected on your phone and PocketReins running on the computer.',
  // Main screen
  '切换项目':'Switch project','等待同步':'Waiting','连接中':'Connecting','设置':'Settings','需要你确认':'Needs your approval',
  '等待电脑连接…':'Waiting for the computer…','添加图片或文件':'Add pictures or files','会话':'Sessions','新会话':'New session','功能':'Tools','发送':'Send','关闭':'Close',
  '逐次询问':'Ask first','自动改文件':'Auto-edit','只分析':'Analyze only','跳过审批':'Skip approvals',
  '默认模型':'Default model','默认':'Default','取消':'Cancel','停止':'Stop','复制':'Copy','查看':'View','保存':'Save','返回':'Back','发到微信':'Send to WeChat',
  '{1} · {2}：{3}':'{1} · {2}: {3}','等待你确认':'Waiting for you','排队：{1}':'Queued: {1}',
  '正在打开…':'Opening…','正在读取…':'Loading…','正在读取对话…':'Loading conversation…','正在读取之前的对话…':'Loading earlier messages…',
  '这个会话还没有内容':'This session is empty','开始新会话':'Start a new session','告诉 {1} 你想在这个项目里做什么。':'Tell {1} what you want to do in this project.',
  '⏹ 已停止。已写入的改动不会回滚。':'⏹ Stopped. Changes already written are kept.','这一轮正在电脑上执行。':'This turn is running on the computer.',
  '（没有文字回复）':'(No text reply)','没有文字回复':'No text reply','（无文字）':'(No text)','（正在执行）':'(Running)','正在执行':'Running',
  '{1} · 用时 {2}':'{1} · took {2}',
  '继续输入，会排在当前任务之后…':'Type to queue another task…','输入任务…':'Type a task…',
  '{1} 秒':'{1} s','{1} 分 {2} 秒':'{1} min {2} s','{1} 分':'{1} min','{1} 小时 {2} 分':'{1} h {2} min',
  '刚刚':'just now','{1} 分钟前':'{1} min ago','{1} 小时前':'{1} h ago','{1} 天前':n=>some(n,'day')+' ago',
  // Round table
  '模型和思考强度':'Models and thinking','和普通对话一样':'Same as the conversation','思考强度 {1}':'Thinking {1}','读取选项超时':'Loading the options timed out',
  '请等这一轮讨论结束，再调整模型':'Wait until this round is over to change the model','每个座位可以单独选择，只影响这个项目的圆桌会议。从下一次发言起生效。':'Each seat has its own choice. It applies to the round table of this project, from the next contribution on.',
  '连续讨论':'Keep going','连续讨论几轮？':'How many rounds in a row?','连续 {1} 轮':'{1} rounds','停止讨论（第 {1} 轮，共 {2} 轮）':'Stop (round {1} of {2})',
  '大家自动接着回应，到数就停。每一轮会用掉每位 Agent 一次对话的额度。你可以随时插话或停止；有人没能发言时会提前停下。':'Everybody keeps responding and stops after the last round. Each round uses one conversation of quota per agent. You can speak or stop at any time. It ends early if someone could not speak.',
  '请看我放到桌面上的文件。':'Please look at the files I put on the table.','保存记录':'Save','保存会议记录':'Save the meeting','保存这次会议的记录':'Save this meeting','正在整理…':'Preparing…',
  'Markdown 文件，包含这次会议的全部发言。':'A Markdown file with everything said in this meeting.','存到项目文件夹':'Save to the project folder','已存到项目：{1}':'Saved to the project: {1}',
  '桌面还是空的，没有可以保存的内容':'The table is empty, there is nothing to save','会议记录保存失败，请检查文件夹权限和磁盘空间':'Could not save the meeting. Check the folder permissions and the disk space','同名的会议记录太多，请先整理':'Too many saved meetings with this name. Tidy up first',
  '圆桌':'Table','圆桌会议':'Round table','离开圆桌':'Leave the table','会议':'Meetings','再来一轮':'Another round','总结':'Sum up','停止讨论':'Stop','问谁':'Who to ask',
  '你':'You','空位':'Empty','问大家':'Ask all','只问 {1}':'Only {1}','只问 {1}…':'Ask only {1}…','这个座位还空着，以后可以请新的 Agent 入座':'This seat is empty. Another agent can take it in the future',
  '{1} 的会议总结':'Minutes by {1}','你问 {1}':'You to {1}','没能发言：{1}':'Could not speak: {1}','交给 {1} 去做':'Hand to {1}','请按圆桌会议的结论执行：':'Carry out the conclusions of the round table:',
  '第 {1} 轮':'Round {1}','桌面还是空的':'The table is empty',
  '提出一个关于这个项目的问题。大家先各自写下看法，再互相回应。所有发言都放在桌面上，每个人都能看到。':'Ask something about this project. Everyone first writes down their own view, then they respond to each other. Every contribution lies on the table for all to see.',
  '会议里的 Agent 只读项目，不会修改文件。每一轮会用掉每位 Agent 一次对话的额度。':'At the table, agents only read the project and never change files. Each round uses one turn of every agent\'s allowance.',
  '{1} · {2}':'{1} · {2}','随时可以插话，下一位会看到…':'Speak up any time. The next one will read it…','说说你的看法…':'Say what you think…','今天讨论什么？':'What shall we discuss?',
  '请谁来总结？':'Who should sum up?','总结会写明结论、共识、分歧和下一步，并放到桌面上。':'The minutes cover the conclusion, what is agreed, what is disputed and the next steps. They are put on the table.',
  '开新会议':'New meeting','{1} 张卡片 · {2}':(n,t)=>some(n,'card')+' · '+t,'每个项目保留最近 10 次会议。':'Each project keeps its last 10 meetings.',
  '这个座位还空着':'This seat is empty','桌面放满了，请先总结，再开新会议':'The table is full. Sum up, then start a new meeting','桌面还是空的，请先提出要讨论的问题':'The table is empty. Ask a question first',
  '这一轮还没有结束，请稍候或先停止':'This round is still going. Wait or stop it first','没有找到这次会议':'This meeting was not found','发言超过 10 分钟，已跳过':'Took longer than 10 minutes and was skipped',
  '没有给出发言':'Gave no answer','Agent 进程意外退出。请在电脑上确认 CLI 可以正常运行。':'The agent stopped unexpectedly. Check on the computer that its CLI works.','请输入 1 至 8000 个字符':'Enter 1 to 8000 characters',
  // Approvals
  '拒绝':'Deny','允许':'Allow','需要你确认：{1}':'Needs your approval: {1}','（没有提供内容）':'(No details provided)','本次会话都允许':'Allow all in this session',
  '或输入其他回答':'Or type another answer','输入回答':'Type an answer','提交':'Submit','请回答所有问题':'Answer all questions',
  // Files
  '保存到手机':'Save to phone','只显示开头 {1}，全文 {2}，请保存后查看。':'Showing the first {1} of {2}. Save the file to see all of it.',
  '正在读取 {1} / {2}':'Loading {1} / {2}','文件不完整，请重试':'The file is incomplete. Try again',
  '正在下载更新，请稍候':'An update is downloading. Please wait','正在保存另一个文件，请稍候':'Another file is being saved. Please wait',
  '正在传输另一个文件，请稍候':'Another file is being transferred. Please wait','无法打开系统的保存界面':'Cannot open the system save dialog',
  '写入失败，请检查手机存储空间':'Cannot write the file. Check the free space on your phone','正在保存 {1} / {2}':'Saving {1} / {2}','已保存 {1}':'Saved {1}',
  '移除 {1}':'Remove {1}','上传失败':'Upload failed','无法读取这个文件':'Cannot read this file','一次最多发送 10 个文件':'You can send up to 10 files at once',
  '{1} 为空或超过 50 MB':'{1} is empty or larger than 50 MB','图片':'Pictures','从相册选择，可多选':'Choose one or more from your gallery',
  '文件':'Files','每个不超过 50 MB':'Up to 50 MB each','请查看我发来的文件。':'Please look at the files I sent.',
  // Updates
  'App 有新版本 {1}，点此更新':'App version {1} is available. Tap to update','无法写入更新包，请检查手机存储空间':'Cannot store the update. Check the free space on your phone',
  '更新包不完整，请重试':'The update is incomplete. Try again','正在下载更新 {1}%':'Downloading update {1}%','已交给系统安装，如有提示请确认':'Handed to the system. Confirm if it asks',
  '允许 PocketReins 安装更新':'Allow PocketReins to install updates',
  '安卓要求先允许一次。打开「允许来自此来源的应用」后返回，再点一次更新。':'Android asks for this once. Turn on “Allow from this source”, come back and tap update again.',
  '去设置':'Open settings','更新到 {1}？':'Update to {1}?','当前是 {1}。更新包 {2}，从你的电脑加密下载。':'You have {1}. The update is {2} and comes encrypted from your computer.',
  '安装时 App 会关闭，完成后请重新打开。配对会保留，电脑上的任务继续执行。':'The app closes while it installs. Open it again afterwards. Your pairing is kept and tasks on the computer keep running.',
  '下载并安装':'Download and install','以后再说':'Later',
  // Sheets
  '项目':'Projects',
  '权限模式':'Permission mode','跳过所有审批？':'Skip all approvals?',
  'Agent 可以不经确认运行任何命令、修改或删除任何文件。用完请切回「逐次询问」。':'The agent can run any command and change or delete any file without asking. Switch back to “Ask first” when you are done.',
  '确认跳过审批':'Skip approvals','模型':'Model','正在读取可用模型…':'Loading models…','使用电脑上 CLI 的设置':'Use the CLI setting on the computer',
  '正在读取会话列表…':'Loading sessions…','这个项目还没有会话。':'This project has no sessions yet.','复制失败':'Copy failed','已复制':'Copied',
  '当前会话':'This session','上下文':'Context','{1} / {2}（{3}%）':'{1} / {2} ({3}%)','上下文 {1} tokens':'Context: {1} tokens','完成一轮对话后，这里会显示上下文占用。':'Context use appears here after the first turn.',
  '正在读取账户额度…':'Loading account quota…','模型用量':'Usage','账户额度':'Account quota','{1} {2} 到期。':'{1} Expires {2}.','剩余 {1}%':'{1}% left','剩余 {1}% · {2} 重置':'{1}% left · resets {2}',
  '近 7 天':'Last 7 days','刷新':'Refresh','对话详情':'Conversation','复制回复':'Copy reply','返回列表':'Back to list','历史记录':'History','当前是新会话，还没有对话。':'This is a new session with no messages yet.',
  '查看其他会话':'Other sessions','加载更早的对话':'Load earlier turns','这个会话还没有对话内容。':'This session has no messages yet.',
  '任务状态':'Task status','{1}（当前）':'{1} (current)','已运行 {1}':'running for {1}','排队 {1} 条':'{1} queued','停止当前任务':'Stop current task','电脑端已运行':'Computer side running for','复制在电脑上继续的命令':'Copy command to continue on the computer',
  '项目文件':'Files','最近修改':'Recently changed','全部文件':'All files','这个目录里没有可显示的文件。':'No files to show in this folder.','还有 {1} 项没有显示。':n=>some(n,'more item')+' not shown.',
  
  '在消息里提到它':'Mention in message','思考强度':'Thinking','正在读取可用选项…':'Loading options…','越高越仔细，也更慢、更耗额度。切换模型后会恢复默认。':'Higher is more careful, but slower and uses more quota. Changing the model resets this.',
  '使用模型的默认设置':"Use the model's default",'当前模型不支持调整思考强度。':'This model has no thinking levels.',
  '新会话还没有内容，不需要压缩':'A new session has nothing to compact','请等待当前任务完成':'Wait for the current task to finish','压缩上下文？':'Compact the context?',
  '把之前的对话总结成摘要，腾出空间继续聊。Agent 可能会忘记部分细节，这个操作会用掉一些额度。':'Summarizes the conversation so far to make room. The agent may forget some details, and this uses some quota.',
  '开始压缩':'Compact','空闲':'Idle','上下文 {1}%':'Context {1}%','额度和上下文':'Quota','查看和保存':'View and save','压缩上下文':'Compact','腾出空间':'Free up space','常用指令':'Prompts','填入输入框':'Ready to use','从头开始':'Start fresh',
  '开始新会话？':'Start a new session?','之前的对话会保留，可以在「会话」里找回。':'Your earlier conversation is kept. You can find it under “Sessions”.',
  '继续':'Continue','继续完成刚才的任务。':'Continue with the last task.','总结进展':'Summarize progress','总结一下目前的进展：已完成什么、还剩什么、有没有需要我决定的问题。':'Summarize the progress so far: what is done, what is left, and what I need to decide.',
  '检查改动':'Review changes','检查当前还没提交的改动，指出错误和风险，先不要修改文件。':'Review the uncommitted changes and point out mistakes and risks. Do not change any files yet.',
  '运行测试':'Run tests','运行这个项目的测试，告诉我结果。如果失败，说明原因，先不要修改。':"Run this project's tests and tell me the result. If something fails, explain why. Do not change anything yet.",
  '发送成果文件':'Send me the result','把刚才生成的主要成果文件发给我。':'Send me the main file you just produced.','解释一下':'Explain','用简单的话解释你刚才的回复。':'Explain your last reply in simple words.',
  // Changes
  '代码改动':'Changes','改了哪几行':'Line by line','看改动':'Changes','新文件':'New','已删除':'Deleted','已修改':'Changed','图片或大文件':'Picture or large file',
  
  '返回还没提交的改动':'Back to uncommitted changes','{1} 个文件':n=>some(n,'file'),'还没提交 · 分支 {1}':'Not committed · branch {1}','还没提交':'Not committed','只显示前 {1} 个文件。':'Only the first {1} files are shown.',
  '这次提交没有改动这个项目的文件。':'This commit did not change files of this project.','没有还没提交的改动。':'There are no uncommitted changes.','最近的提交':'Recent commits',
  '逐词对比':'By word','逐行对比':'By line','第 {1} 行':'Line {1}','改动太长，只显示开头部分。':'Too long, only the beginning is shown.','图片或大文件无法逐行对比，可以打开看现在的内容。':'Pictures and large files cannot be compared. You can open the current version.',
  '内容没有变化。':'The content is the same.','查看整个文件':'View the whole file',
  '电脑上没有安装 git，无法比较改动':'git is not installed on the computer, so changes cannot be compared','项目太大，读取改动超时':'The project is too large, reading the changes timed out','git 无法读取这个项目的改动':'git cannot read the changes of this project',
  '没有找到这次提交':'Commit not found','文件路径无效':'Invalid file path',
  // Running in the background
  '电脑上已有新版本 {1}，重启电脑端后生效。':'Version {1} is on the computer. Restart the computer side to use it.','电脑上已有新版本 {1}。请在运行电脑端的终端按 Ctrl+C，再重新启动。':'Version {1} is on the computer. Press Ctrl+C in the terminal that runs the computer side and start it again.',
  '任务结束后，电脑端会自动重启。':'The computer side restarts once the tasks are done.','重启电脑端':'Restart the computer side','重启电脑端？':'Restart the computer side?','正在重启电脑端…':'Restarting the computer side…','确认重启':'Restart',
  '还有 {1} 项任务。全部结束后才会重启，不会中断任务。':n=>`${some(n,'task')} still running or waiting. The restart comes after that and interrupts nothing.`,'大约需要几秒，App 会自动重新连接。':'This takes a few seconds. The app reconnects by itself.',
  '电脑端不在后台运行，请在电脑上重新启动':'The computer side does not run in the background. Restart it on the computer',
  '后台连接':'Stay connected','开':'On','关':'Off','打开系统的应用设置':"Open the system's app settings",
  '开启后，App 在后台也保持连接，任务有结果时弹出通知，通知栏会一直显示一条「已连接」。如果仍收不到，请在系统的电池设置里允许 App 在后台运行，不同手机的叫法不同。':'The app stays connected in the background and notifies you when a task has news. A "Connected" notification stays visible. If you still miss notifications, allow background activity for the app in the battery settings of your phone.',
  '任务有结果时通知你？':'Notify you when a task has news?','任务结束或需要你确认时，手机会弹出通知。通知里不显示内容。':'Your phone tells you when a task ends or needs your approval. Notifications show no content.','开启通知':'Turn on','以后再说':'Not now',
  '电脑':'Computer','未连接':'Not connected','地址':'Address','加密':'Encryption','端到端加密，经 Tailscale 连接':'End-to-end, over Tailscale','微信提醒':'WeChat reminders',
  '已开启，App 不在前台时提醒':'On, while the app is in the background','电脑端未登录微信':'WeChat is not signed in on the computer','未知':'Unknown','版本':'Version','App {1} · 电脑端 {2}':'App {1} · computer {2}','语言':'Language',
  '更新 App 到 {1}':'Update app to {1}','开启系统通知':'Turn on notifications','重新连接':'Reconnect','移除配对':'Remove pairing','移除这台电脑？':'Remove this computer?',
  '手机上的密钥会被删除。电脑上的任务继续执行。重新配对时，请在电脑的启动命令后加 --pair。':'The key on this phone is deleted. Tasks on the computer keep running. To pair again, start the computer side with --pair.',
  '确认移除':'Remove','清除失败，请在系统设置中清除应用数据':"Could not delete the key. Clear the app's data in the system settings",

  // Connection
  '正在配对':'Pairing','正在连接':'Connecting','正在重连':'Reconnecting','在线':'Online','电脑没有响应':'Computer not responding','无法保存设备密钥':'Cannot store the device key',
  '连接中断，请查看对话确认是否已执行':'Connection lost. Check the conversation to see whether it went through','电脑不在线，请稍后再试':'The computer is offline. Try again later',
  '电脑没有确认，请查看对话确认是否已执行':'No confirmation from the computer. Check the conversation to see whether it went through',
  '配对失败。请确认手机上的 Tailscale 已连接，并在电脑上重新生成配对码':'Pairing failed. Check that Tailscale is connected on your phone, then create a new pairing code on the computer',
  '配对已失效，请在设置里移除后重新配对':'Pairing revoked. Remove it in Settings and pair again',
  '只支持 Tailscale 的 ts.net 地址':'Only Tailscale ts.net addresses are supported','配对码已失效':'The pairing code is no longer valid','需要新版配对码':'This needs a pairing code from the new version','配对码无效':'The pairing code is invalid',
  '配对码已过期，或手机与电脑的时间不一致':'The pairing code has expired, or the clocks of the phone and computer differ',
  '编码无效':'Invalid encoding','密钥无效':'Invalid key','格式错误':'Invalid format','消息超时':'The message is too old','重复或过多消息':'Repeated message, or too many messages',

  // What the computer reports
  '默认，敏感操作逐次询问':'Asks before each sensitive action','自动接受项目内的文件编辑':'Accepts file edits inside the project','只分析，不修改':'Analyzes without changing anything','跳过所有审批（危险）':'Skips all approvals (dangerous)',
  '正在启动':'Starting','继续执行':'Continuing','已结束':'Finished','已结束，还没查看':'Finished, not viewed yet',
  '运行命令':'Run command','修改文件':'Change files','检索资料':'Search the web','使用工具':'Use a tool','思考':'Thinking','整理回复':'Writing reply','读取文件':'Read file','编辑文件':'Edit file','删除文件':'Delete file','移动文件':'Move file','检索代码':'Search code','读取网页':'Read web page',
  '额外权限':'Extra permissions','提问':'Question','工具':'Tool',
  '不思考':'None','极低':'Minimal','低':'Low','中':'Medium','高':'High','很高':'Very high','最高':'Maximum','极限':'Ultra',
  '当前任务结束后生效。':'Takes effect after the current task.','下一条消息起生效。':'Takes effect from your next message.','正在发到微信':'Sending to WeChat','暂时读不到之前的对话':'Cannot load earlier messages right now',
  '读取历史':'Loading history','读取额度':'Loading quota','{1}超时':'{1} timed out',
  '每周':'Weekly','{1} 天':n=>some(n,'day'),'{1} 小时':n=>some(n,'hour'),'额度':'Quota','本会话累计':'Session total','最近一轮':'Last turn','Gemini 模型':'Gemini models','Claude 和 GPT 模型':'Claude and GPT models',
  '工作区额度已用完，暂时不能使用。可等待重置，或联系工作区管理员。':'The workspace is out of quota. Wait for the reset or ask your workspace admin.','额度已用完，暂时不能使用。':'Out of quota for now.',
  '账户里有 {1} 次免费重置机会，需要在电脑上使用。':n=>`Your account has ${some(n,'free reset')}, to be used on the computer.`,
  'Antigravity 没有返回额度信息':'Antigravity returned no quota information','读取 Antigravity 额度失败，请稍后重试':'Cannot read the Antigravity quota. Try again later',
  '文件数据无效':'Invalid file data','文件为空或超过 50 MB':'The file is empty or larger than 50 MB','文件传输中断，请重新添加':'The transfer was interrupted. Add the file again','一次最多发送 {1} 个文件':'You can send up to {1} files at once',
  '有文件没有传完，请重新添加':'A file did not finish uploading. Add it again','文件位置无效':'Invalid file position','文件在传输时被修改了，请重试':'The file changed during the transfer. Try again','电脑上的更新包已变化，请重试':'The update on the computer has changed. Try again',
  '找不到文件 {1}':'File not found: {1}','不是文件 {1}':'Not a file: {1}','只能发送项目目录内的文件':'Only files inside the project can be sent','只能读取项目目录内的文件':'Only files inside the project can be read','只能查看允许的项目目录':'Only allowed project folders can be viewed',
  '轮数无效':'Invalid number of turns','电脑端已重启，请核对后再操作一次':'The computer side has restarted. Check and try again','当前任务还在执行，请先停止或等待完成':'A task is still running. Stop it or wait for it to finish',
  '请输入 1 至 20000 个字符':'Enter 1 to 20000 characters','排队已满（{1} 条），请等待当前任务完成':'The queue is full ({1}). Wait for the current task to finish','这个任务已经结束':'This task has already ended','这条消息已经开始执行':'This message is already being worked on',
  '这项请求已经处理过了':'This request has already been handled','请选择一个选项':'Choose an option','无效的选择':'Invalid choice','没有找到这个会话，请刷新列表':'Session not found. Refresh the list','无效的设置':'Invalid setting',
  '电脑端没有连接微信':'WeChat is not connected on the computer','电脑端不支持这个操作，请更新':'The computer side does not support this. Update it',

  // Projects, undo and appearance
  '请先连接电脑，再从其他 App 分享':'Connect your computer first, then share from other apps','无法读取分享的文件 {1}':'Cannot read the shared file {1}','已放进输入框，请核对项目后发送':'Added to your message. Check the project, then send','要从手机添加项目，先在电脑上运行一次 ./pocketreins service install --allow ~/Projects，把 ~/Projects 换成放项目的目录。':'To add projects from your phone, run this once on the computer: ./pocketreins service install --allow ~/Projects. Replace ~/Projects with the folder that holds your projects.','添加项目':'Add a project','移除项目':'Remove a project','添加「{1}」':'Add “{1}”','已添加 {1}':'Added {1}','这个目录已经在项目列表里。':'This folder is already in the list.','或选择里面的文件夹':'Or choose a folder inside','选择文件夹':'Choose a folder','已添加':'Added','这里没有可以添加的文件夹。':'There are no folders to add here.','返回上一级':'Up one level','移除哪个项目？':'Remove which project?','移除「{1}」？':'Remove “{1}”?','只是从手机上移除，电脑上的文件和对话都会保留。':'It only leaves the list. Its files and conversations stay on the computer.','现在不能从手机添加项目，移除后要在电脑上才能加回来。':'Projects cannot be added from this phone at the moment, so you would need the computer to bring it back.','已移除 {1}':'Removed {1}','没有看到想要的项目？':'Missing a project?',
  '这些文件夹各自用 git 管理，选一个查看：':'These folders each have their own git. Choose one:','这个项目没有用 git 管理，所以看不到改动，也不能撤销。':'This project does not use git, so changes cannot be shown or undone.','开始记录改动':'Start tracking changes','开始记录改动？':'Start tracking changes?','正在查看这个项目…':'Looking at this project…','会在这个项目里建立 git 记录，把现在的样子作为起点。之后就能看到每个文件改了什么，也能撤销。':'This sets up git in the project, with its current state as the starting point. From then on you can see what changed in each file, and undo it.','记录的文件':'Files to track','{1} 个 · {2}':'{1} · {2}','只记录代码和文字。图片、PDF、数据、超过 1 MB 的文件和密码类文件不记录，也不能撤销。记录只留在电脑上，不会上传。':'Only code and text are tracked. Pictures, PDFs, data, files over 1 MB and files with passwords are not, and cannot be undone. The record stays on your computer and is not uploaded.','里面有 {1} 个文件夹已经各自用 git 管理，不会重复记录。':n=>`${some(n,'folder')} inside already ${Number(n)===1?'has its':'have their'} own git and will not be tracked again.`,'开始记录':'Start tracking','正在记录…':'Setting up…','已开始记录':'Tracking changes','这是新文件，撤销后会从项目里移走。':'This is a new file. Undoing moves it out of the project.','这个文件被删除了，撤销后会恢复。':'This file was deleted. Undoing brings it back.','撤销这个文件的改动':'Undo changes to this file','撤销这个文件的改动？':'Undo changes to this file?','文件会恢复成上次提交时的样子，包括你自己还没提交的修改。':'The file goes back to the last commit. That includes changes of your own that you have not committed.','现在的内容会备份 30 天，可以在「撤销过的改动」里找回。':'The current content is kept for 30 days. You can get it back under “Undone changes”.','确认撤销':'Undo changes','已撤销 {1}':'Undone: {1}','撤销过的改动':'Undone changes','撤销过的改动（{1}）':'Undone changes ({1})','找回这份改动？':'Bring this change back?','撤销前这个文件是删除状态，找回后会再次删除。':'The file was deleted before you undid that. Bringing the change back deletes it again.','文件会换成撤销前的内容。如果之后又改过，现在的内容也会先备份。':'The file gets the content it had before you undid the change. If it was edited since, that version is backed up first.','确认找回':'Bring back','已找回 {1}':'Brought back {1}','没有撤销过的改动。':'No undone changes.',
  '外观':'Appearance','自动':'Auto','浅色':'Light','深色':'Dark',
  'Agent 正在这个项目里工作，请等任务结束':'An agent is working in this project. Wait for its task to end','项目目录已不存在':'The project folder no longer exists','这个文件所在的目录是链接或已被替换，请在电脑上处理':'The folder of this file is a link or was replaced. Sort this out on the computer','这里现在是一个目录，请在电脑上处理':'This is a folder now. Sort this out on the computer','文件超过 200 MB，请在电脑上处理':'The file is larger than 200 MB. Sort this out on the computer','无法备份这个文件，没有做任何改动: {1}':'Cannot back up this file, so nothing was changed: {1}','这个文件有合并冲突，请先处理冲突':'This file has a merge conflict. Resolve it first','这个文件没有可以撤销的改动':'This file has no changes to undo','这个文件刚刚又有变化，请重新查看后再撤销':'This file has just changed again. Look at it again before you undo','撤销没有成功，可能有其他程序正在使用 git，请稍后再试':'Could not undo. Another program may be using git, so try again later','没有找到这份备份，可能已经恢复过了':'Backup not found. It may have been used already','恢复没有成功: {1}':'Could not bring it back: {1}','这个项目的文件太多，请在电脑上用 git 管理':'This project has too many files. Set up git on the computer','这个项目已经在用 git 管理':'This project already uses git','这个目录里没有可以记录的代码或文字文件':'This folder has no code or text files to track','这个项目里已有 .git，但 git 无法读取，请在电脑上检查':'This project has a .git that git cannot read. Check it on the computer','git 没有完成记录':'git could not finish','只能从电脑上允许的目录里添加项目':'Projects can only be added from folders allowed on the computer','电脑上还没有允许从手机添加项目':'The computer does not allow adding projects from the phone yet','请选择里面的一个目录':'Choose a folder inside this one','最多 {1} 个项目，请先移除不用的':'{1} projects at most. Remove one you no longer need','这个项目已经不在列表里':'This project is no longer in the list','至少要保留一个项目':'At least one project must stay','这个项目还有任务在执行，请先停止或等待完成':'This project still has a task running. Stop it or wait for it to finish',

  // What the Android shell reports
  '请在系统设置中允许 PocketReins 安装未知应用':'Allow PocketReins to install unknown apps in the system settings','更新包校验失败，请重试':'The update did not pass its check. Try again','电脑提供的不是新版 PocketReins':'The computer did not offer a newer PocketReins',
  '无法安装更新: {1}':'Cannot install the update: {1}','无法打开系统的安装界面':'Cannot open the system installer','已取消更新':'Update cancelled','手机存储空间不足，无法更新':'Not enough free space on your phone to update','系统阻止了这次更新':'The system blocked this update',
  '签名与已安装的 App 不一致，无法更新':'The signature differs from the installed app, so it cannot be updated','更新失败':'Update failed','更新失败: {1}':'Update failed: {1}'
}
// Whole texts that the computer puts where a message would be. Kept apart: a message that only says 继续 is not ours to translate.
const instead={
  '（无标题）':'(Untitled)','（文件）':'(Files)','❌ 执行失败':'❌ Failed','请在电脑上检查登录和会话。':'Check the sign-in and the session on the computer.',
  '上下文已压缩，可以继续对话。':'Context compacted. You can carry on.','操作被拒绝，本轮已结束。请告诉我接下来怎么做。':'The action was denied and this turn has ended. Tell me what to do next.',
  'Agent 进程意外退出。请在电脑上确认 CLI 可以正常运行。若会话无法恢复，可新建会话。':'The agent stopped unexpectedly. Check on the computer that its CLI works. If the session cannot be resumed, start a new one.',
  'Agent 进程已退出':'The agent has exited','Codex 进程已退出':'Codex has exited','Antigravity 进程已退出':'Antigravity has exited',
  '（Codex 未提供改动内容）':'(Codex did not provide the changes)','（Codex 未提供命令内容）':'(Codex did not provide the command)','（Antigravity 未提供详细内容）':'(Antigravity did not provide details)'
}
// Remarks that the computer adds to somebody's text.
const added=[[/^（文件）/,'(Files)'],[/\n…（已截断，全文共 (\d+) 字符?）/g,'\n… (cut off, $1 characters in total)'],[/\n# 目录 /g,'\n# Folder '],
  [/\n\[附 (\d+) 个文件\]$/,(_,n)=>`\n[${some(n,'file')} attached]`],[/ \[(\d+) 个文件\]$/,(_,n)=>` [${some(n,'file')}]`],
  [/\n\n⚠️ 回复提前结束 \((.*)\)$/,'\n\n⚠️ The reply ended early ($1)'],[/^访问网络 (\S+)$/,'Network access to $1']]

const english={...words,...instead},own=(map,key)=>Object.hasOwn(map,key)?map[key]:undefined
const fill=(to,values)=>typeof to==='function'?to(...values):to.replace(/\{(\d)\}/g,(_,n)=>values[n-1])
// Finished sentences from the computer, matched against the entries with values. Longest first: the most specific wins.
const patterns=Object.keys(english).filter(k=>/\{1\}/.test(k) && /[\u4e00-\u9fff]/.test(k)).sort((a,b)=>b.length-a.length)
  .map(k=>[new RegExp('^'+k.replace(/[.*+?^$()|[\]\\]/g,'\\$&').replace(/\{\d\}/g,'(.+?)')+'$','s'),english[k]])

let now='zh'
export const language=()=>now
export function setLanguage(to) {now=Object.hasOwn(languages,to)?to:'zh'}
// The app's own words: say`已保存 ${name}`
export function say(parts,...values) {
  const to=now==='en' && own(english,parts.reduce((s,p,i)=>s+`{${i}}`+p))
  return to?fill(to,values):parts.reduce((s,p,i)=>s+values[i-1]+p)
}
// A finished text from elsewhere, such as an error from the computer.
export function tr(text) {
  if (now!=='en' || !text) return text
  const to=own(english,text)
  if (typeof to==='string') return to
  for (const [match,to] of patterns) {
    const m=match.exec(text)
    if (m) return fill(to,m.slice(1).map(v=>own(english,v)||v))
  }
  return text
}
// What a person or an agent wrote: only the computer's remarks change.
export function remarks(text) {
  if (now!=='en' || !text) return text
  return own(instead,text)||added.reduce((s,[from,to])=>s.replace(from,to),text)
}
