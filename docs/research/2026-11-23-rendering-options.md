# 桌宠、壁纸渲染及桌面交互研究

日期：2026-11-23。范围：官方文档核对、当前源码检查、只读进程／窗口采样和临时隔离复现。没有更改产品实现，没有操作用户界面或重启正在运行的壁纸／桌宠。仓库此前没有研究笔记目录，现放入 `docs/research/`。

本文把“官方保证”“本地源码事实”和“建议／待验证推断”分开。性能收益不填未经实测的 MB、CPU 或百分比。

## 本机实测与隔离复现

以下为本次研究期间的快照，数值会随缓存、页面和其他程序变化。MB/GB 在本节按 MiB/GiB 换算；不是安装包或磁盘缓存大小。

### 内存由谁占用

通过 `Win32_Process` 父子关系及 WebView2 的 UDF 归属确认当前只有一份 Deskland 和一份桌宠，两套 WebView2 进程组。用 `Win32_PerfFormattedData_PerfProc_Process.WorkingSetPrivate` 统计私有驻留物理页，`PrivateBytes` 统计私有提交。

| 进程组 | 私有驻留物理内存 | 私有提交 |
| --- | ---: | ---: |
| Deskland C# 宿主 | 约 21 MiB | 约 41 MiB |
| 壁纸／设置 WebView2 组 | 约 355 MiB | 约 425 MiB |
| 桌宠 Rust 宿主＋WebView2 组 | 约 203 MiB | 约 272 MiB |
| 合计 | 约 579 MiB | 约 738 MiB |

早一次私有提交合计约 717 MiB，因此这是约 0.7 GiB 的提交规模，不能由几次快照断言持续泄漏。直接相加完整工作集约 1.2 GiB，含共享页的重复计入，不等于它独占 1.2 GiB RAM；本表也没有单列显存或内核资源。

主要项为壁纸 GPU 辅助进程约 200 MiB 私有驻留、87 MiB 左右 renderer；桌宠 renderer 约 87 MiB、GPU 辅助进程约 71 MiB。这里“GPU 进程内存”是该辅助进程的 CPU 地址空间统计，不是显卡 VRAM。

整机可见物理内存 31.61 GiB，第一次采样可用 7.27 GiB。其他占用显著：10 个 Python/pythonw 合计私有驻留约 2.35 GiB、私有提交约 11.94 GiB；ChatGPT 一组约 1.55 GiB／2.96 GiB。Python 最大单进程约 1.43 GiB 私有驻留／4.46 GiB 提交，另一个约 0.72 GiB／2.79 GiB。这不能据此推定 Python 属于哪个业务或建议直接结束它们，本次没有读取它们的脚本／业务内容，也没有结束任何进程。

### 已复现：桌宠预览卡片保留旧引擎

- `prototype/pets.js` 的 `renderPets()` 调用 `renderPetCards(true)`，每次重新进入桌宠页会替换卡片 DOM。
- `host/KuroCat/preview.ts` 为每张新 canvas 建立 `KuroCatEngine`，虽然缓存是 WeakMap，但引擎构造器注册了 `window.addEventListener('resize', () => this.resize())`。
- resize 监听器的闭包强引用引擎，引擎又引用 canvas；`stop()` 只停动画，没有注销监听器，也没有 `dispose()`。WeakMap 无法打断这个强引用链。
- 隔离脚本直接用 esbuild 加载现有完整引擎，模拟 window 事件目标与 canvas 生命周期：创建并丢弃 70 张卡片后仍有 **70 个 resize 回调**；向这些回调发送 resize 时，旧引擎仍被访问。返回 `disposeMethod: "undefined"`。
- 这确认了生命周期保留路径；不是对当前真实 WebView2 已泄漏多少 MiB 的测量。建议先修复回收，再用反复切换页面＋实际 heap snapshot 验证。

临时复现命令：`node "$env:TEMP\deskland-research-20261123.cjs"`（临时脚本不进入产品或发布清单）。

### 悬停高亮：已有边界证据，尚未复现失灵瞬间

用户已确认异常是 **Windows 桌面图标原生悬停高亮框**。

只读枚举实际 HWND：43 个照明 patch，全都可见、禁用，且均带 layered＋transparent 样式；与当前源码一致。对 Explorer 桌面 ListView 连续发 50 次只读 WM_NULL 响应探测，平均约 0.121ms，最大约 2.158ms，无超时。此时鼠标在其他应用，热项为 -1，因此不能把这组数据当作“异常悬停时 Explorer 正常”的证明。

优先待验证的解释：照明子窗口更新影响原生 hover 跟踪／绘制、实际命中或 capture 状态不一致、繁忙时消息队列延迟。照明层直接依附 Explorer 图标列表，比与图标位置无关的桌宠渲染更接近该症状；这只是排查优先级，不是已证根因。

修复前需要在同一图标、同一鼠标路径下做照明开／关对比，并同时记录 ListView 热项、选中状态、真实命中、捕获窗和 patch 更新。若热项已变但视觉不变，修绘制／遮盖；若热项没变，修消息／命中／capture。不能用“强制刷新高亮”掩盖两类问题。

临时只读探测：`powershell -File "$env:TEMP\deskland-window-research-20261123.ps1"`。

### 框选：确认了哪些限制，什么仍待查

临时 C# 隔离探针直接提取当前 `DesktopAt` 和 `ReadDesktopMouse` 两个原方法，保留系统拖动阈值流程，模拟 Raw Input、桌面命中与消息输出。结果：

| 场景 | 当前源码结果 |
| --- | --- |
| 空白处按下，框内包含系统图标，空白处松开 | 发送 `desktopSelect`，后续空白点击发送 `desktopClick` |
| 空白处按下，松开点在系统图标上 | 同样发送 `desktopSelect`，后续空白点击发送 `desktopClick` |
| 从系统图标上按下再拖动 | 不建立壁纸框选候选，只保留 Explorer 原生拖图标行为 |

此探针模拟了 OS 命中结果，**没有模拟真实 Explorer 捕获与消息调度**。所以它证明“源码没有按框内含图标取消”的规则，不能证明真实桌面链路没有问题。

另一隔离探针直接运行 `pastoral-scene.js` 的当前 `clickAt`：已选中物体时，点击图标区域不会移动且保留选择；点击空白处会移动。这是现存的目标命中限制。`PastoralSelection.move` 另有整组结构限制：同选房屋／羊圈若 `relocateBuildings` 失败，就提前返回 0，其他同选小物体也不会移动；此分支是源码事实，尚未证明它就是用户这次的失败路径。

负责人后续明确的产品语义是：**选框只要包含或与系统图标相交，就不选择、不移动任何壁纸物体，并清除上一次物体选择；只有完全不含图标的选框才用于物体搬移。** 此前把“包含图标则不移动”理解成要修复的故障不正确。上述探针是原始行为的机制证据，不代表产品要求。应保留“空白处开始，避免抢系统图标拖动”的行为。

如仍有非预期的手势丢失，可给一组手势一个序号，分别记录 down／超过阈值／up／宿主派发／JS 命中数／移动结果及拒绝原因；仅研究日志，不记录桌面文件名或键盘内容。

对于无法落地，应给出阻挡／无可移动对象的明确反馈，并约定整组移动还是可移动部分移动；不能把“0 个命中”“没收到手势”和“碰撞失败”都表现成没反应。

临时复现命令：`node "$env:TEMP\deskland-marquee-research-20261123.cjs"` 后用 .NET Framework csc 编译生成的同名 .cs，再运行隔离 exe；现有 `tools/test-pastoral-selection.cjs` 只覆盖模型选取／移动，未覆盖 Explorer→Raw Input→宿主→WebView2 的完整链路。

### 建议的实施顺序及验收

1. **交互与回收优先：** 先做照明 A/B 和手势分段证据；修复所证路径、补跨图标框选用例；给预览引擎完整 dispose，取消监听器，复用卡片或提供静态预览绘制入口。
2. **保留现有角色的低成本优化：** 缓存键盘、键帽文字、固定阴影；动态按键／爪子／表情分层。当前键盘每帧重走所有键的路径和文字，实际 30fps 限制不能消除这些重复工作。闲置降低绘制频率，输入立即唤醒，继续尊重眨眼／呼吸动效。隐藏／暂停时停止动画与不必要工作。
3. **减少状态广播：** 当前 `deskland::stats()` 每秒还发送全量设置＋七角色目录。把目录与设置改为变化时发送，计数只发计数。位置目前靠保存文件＋watcher 同步，改协议时必须保留位置／MCP 改皮肤的同步。
4. **再做共享 WebView2 进程组的最小原型：** 保留独立置顶窗口，核对双方环境选项，量化实际减少的 browser／GPU 基线，不预报固定节省值。
5. **确有长期内存目标时才移植原生桌宠：** 小窗口优先评估 Direct2D＋DirectComposition；保留现有 Rust 输入／密码保护／MCP，逐个迁移绘制。全壁纸重写不在这个建议内。

验收应包含：反复进入／退出桌宠页后已分离 canvas／引擎不线性增长；悬停、离开、单击、双击、拖图标和框选同时正常；含图标框选必须拒绝物体搬移，不含图标框选允许搬移；正反向、松手在图标／空白、DPI、多屏、鼠标高回报率及暂停恢复；性能比较固定角色／尺寸／DPI／视图与预热，报告 CPU、私有驻留／提交、GPU 和输入延迟，不能只报告 fps。

## 第 1 阶段实现与验证

- 桌宠引擎新增幂等 `dispose()`，注销 resize 监听、停止动画并清除回调。预览卡片在目录变化时销毁旧引擎，切换标签复用现有 canvas。真实桌宠页面退出也销毁引擎。
- `test-pet-lifecycle.cjs`：70 次创建／销毁后，resize 监听和 rAF 数量均为 0；`test-kurocat.cjs`：30 次标签往返不重建卡片，目录变化时先释放旧预览。
- 用户对照确认：关闭图标照明后，Windows 原生悬停高亮恢复正常。首次仅把 patch 移为 ListView 的兄弟窗口不足以修复，用户仍反馈卡顿。
- 最终调整为不挂接任何 Explorer 父窗／owner 的独立分层工具窗口，保持禁用、输入透明、不激活，Z 序放在桌面根窗上方且普通应用下方。随桌面重排恢复位置。
- `test-icon-light.cs` 使用真实 Win32 HWND 验证：无外部父窗／owner、实际像素坐标正确、非 topmost、不出现在任务切换、低于应用且高于桌面、桌面重排后可恢复、放置不改变前台窗口。实际运行枚举确认 43 个独立 overlay，Explorer 图标列表和 DefView 内的附加窗口均为 0。真实鼠标悬停最终效果仍需现场确认。
- 框选新规则在 `pastoral-scene.js::selectBox` 统一执行，因此真实桌面、预览和演示使用相同行为。中英文参数提示同步。`test-pastoral-icon-selection.cjs` 覆盖混合／反向／部分交叠、旧选择清除、边界接触、不含图标框选和宿主预览派发。
- 构建后的真实桌宠仍通过 30fps、暂停 0 帧、七角色、布局方向、皮肤增删和正常退出检查；已替换本地运行版本，保留用户壁纸和桌宠设置。未发布安装包。

## 结论与优先级

1. **先完善现有 Canvas 缓存和休眠，再决定是否重写原生渲染。** 桌宠已经限制实际绘制到 30fps；进一步收益主要来自减少每帧路径／文字重建、缩小动态区域、真正闲置时停止调度。把现有代码再改成 30fps 不能重复获得收益。
2. **当前桌宠独立 UDF 是独立 WebView2 进程组的直接原因之一。** 壁纸和设置页已使用同一 UDF；仅把两者改成共享一个 C# Environment 对象，不能据此宣称又省下一整个浏览器组。桌宠与壁纸跨进程共享在 API 模型上可行，但配置兼容性和故障耦合需另外证明。
3. **不能用进程名相同就相加、或只看宿主内存衡量总成本。** 应识别各 UDF 对应进程组，分别报告私有提交、工作集和 GPU 指标；工作集含共享页，简单求和会重复计入。
4. **不能把 `HTTRANSPARENT` 当作跨线程 Explorer 交互修复。** 但同样不能忽略当前 overlay 的 `WS_EX_LAYERED`、`WS_DISABLED`：这两个条件分别存在官方支持的鼠标穿透／交父窗语义。因此“0x20 只能同线程，所以现代码必然挡鼠标”这个诊断不成立。
5. **先区别视觉覆盖和事件丢失。** 即使 Explorer 仍收到悬停／选择事件，位于图标上方的彩色 silhouette 也可能覆盖它原本的悬停视觉。是否实际发生必须 A/B 隐藏 overlay、观察 Explorer 热项／选择状态并核对事件，不能只凭屏幕观感认定根因。
6. **Raw Input 适合后台监听，但原始位移不是屏幕像素。** 相对 `lLastX/Y` 不受系统鼠标速度影响，不能累加替代桌面坐标。对“空白按下→超过拖动阈值→抬起”的判定，应保留真实绝对坐标的来源和时间语义。

## 当前源码提供的事实

| 位置 | 已见事实 | 含义 |
| --- | --- | --- |
| `host/DesktopHost.cs:1045`、`:1165` | 设置与壁纸都用 `Log.DataDir/WebView2`，分别 `EnsureCoreWebView2Async(null)` | 同 UDF 不等于独立进程组，也不要求托管 Environment 对象引用相同 |
| `host/DesktopPet.cs:57` | 子进程设置 `WEBVIEW2_USER_DATA_FOLDER` 到 `Pet/WebView2` | 与主壁纸隔离；运行时应按实际命令行／进程 API 确认各组 |
| `third_party/KuroCat/src/catEngine.ts:376` | 幂等 `start()`，30fps 绘制门控；`:398` 取消 rAF | 无重复启动循环；但等待期间仍可在每次显示刷新时收到 rAF 回调 |
| `third_party/KuroCat/src/catEngine.ts:1044` | 每次 `render()` 清全画布并画场景；呼吸随时间变化 | “没有键鼠输入”仍不是静止画面，按需刷新需先定义闲置动效策略 |
| `third_party/KuroCat/src-tauri/tauri.conf.json` | 透明、置顶、无装饰窗口；`backgroundThrottling: disabled` | 需宿主主动管理暂停／不可见状态，不能只依赖浏览器默认节流 |
| `host/DesktopIconLight.cs:29` | patch 是 Explorer ListView 的子窗；`WS_DISABLED`，`WS_EX_LAYERED | WS_EX_TRANSPARENT`；按形状裁剪 | 不只一个“透明”标志；需分别验证绘制、命中和最终消息接收者 |
| `host/DesktopHost.cs:1558` | Raw Input 按钮边沿与 `GetMessagePos()` 坐标；有拖动阈值和空白处命中检测 | 当前并没有把 `LastX/Y` 直接当屏幕坐标；不能把不存在的问题写成现存 bug |

本地行号以本次研究时文件为准，后续修改可能移动。

## WebView2 共享：可以省什么、不能保证什么

**官方保证：** 一个进程组包含一个 browser、若干 renderer 和 GPU 等辅助进程；同 UDF 且环境配置相同的多个 Environment 对象指向相同组，跨宿主进程亦可。网页站点隔离仍可能产生额外 renderer，不保证“一个页面一个进程”或“共享后只剩一个进程”。配置不一致（如语言）可导致创建失败。[微软进程模型](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/process-model)

**共享边界：** UDF 存放 cookie、缓存等浏览数据；同 UDF 的共享只限同一登录会话，具体限同一个 HDESKTOP。把目录改成相同同时意味着共享浏览数据和生命周期管理，不只是一个内存选项。[微软 UDF 管理](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/user-data-folder)

**建议：** 主程序集中创建 Environment 可提高配置一致性、便于管理，但它不是当前壁纸／设置重复 browser 的已证修复。若实验桌宠合用 UDF，先清点 Tauri 与 WinForms 的 runtime 路径、Language、附加浏览器参数、排他 UDF 访问和 profile 配置，验证任意启动／退出顺序、两端导航和恢复；不要直接替换目录交付。当前桌宠显式有 `--autoplay-policy=no-user-gesture-required`，主程序没有同样显式设置；这是需核对项，不等于已经证明两端全部有效选项不同。

**官方性能建议：** 共享 Environment／进程、避免多余 WebView，对不活动视图使用低内存目标或挂起。`TrySuspendAsync` 和低内存目标不构成“可见动画继续正常播放且免费省内存”的保证。设置页可按需建立并在关闭时销毁；可见壁纸／桌宠的暂停策略必须由产品语义决定。[WebView2 性能建议](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/performance)

## 内存口径

- **工作集**是进程当前驻留物理页，包含共享和私有页；所有相关 PID 工作集相加可当趋势参考，不能标成无重复的真实总物理占用。读取 .NET `Process` 时先 `Refresh()`。[WorkingSet64 定义](https://learn.microsoft.com/en-us/dotnet/api/system.diagnostics.process.workingset64)
- **私有提交**可汇总相关进程 `PrivateUsage`／`.PrivateMemorySize64`，但它不是“当前物理 RAM”：提交的页可以不驻留。`PROCESS_MEMORY_COUNTERS_EX` 明确区分 WorkingSetSize 与 PrivateUsage。[内存计数器定义](https://learn.microsoft.com/en-us/windows/win32/api/psapi/ns-psapi-process_memory_counters_ex)
- **测量方案建议：** 以每组 browser PID 和 UDF 归属收集全部相关 PID，避免只沿宿主父子树漏算共享实例；固定 runtime、DPI、尺寸、角色、壁纸与预热时间，分别比较“壁纸”“壁纸＋桌宠”“两者＋设置”。GPU 专用／共享内存单列，不能当作私有提交再简单相加。本次不提供未测的节省估计。
- **数学估算而非实测：** RGBA8 单张像素面为 `实际像素宽 × 高 × 4` 字节。420×440 是约 0.705 MiB；DPR=2 时约 2.82 MiB。3840×2160 一张约 31.64 MiB。缓存、交换链、浏览器内部副本会增加，不能拿这一张的大小代替进程内存。

## 渲染路线比较

| 路线 | 适合本项目的改进 | 成本与限制 |
| --- | --- | --- |
| 保留 Canvas | 缓存静态键盘／文字／固定装饰；活动爪子、气泡、身体等按依赖分别绘制；30fps 上限；暂停停止调度 | 改动最小、角色逻辑复用；仍保留 WebView2 基线。呼吸、眨眼、尾巴若持续变化，就不能声称完全按需 |
| Canvas 缓存＋动态局部层 | 缓存尺寸按物理像素与真实 CSS 尺寸计算；仅在尺寸、DPI、皮肤、布局等变化时失效 | 多图层增加像素内存与合成，必须限定缓存数量；有交叠／透明内容时脏区需恢复底图 |
| 原生 Direct2D＋DirectComposition | 缓存 bitmap／geometry；只对改变的内容重绘；平移／透明度／缩放可交合成动画 | 可去掉桌宠的 WebView2 组，但要移植角色、文字、DPI、输入、设备丢失／恢复与透明窗口；没有官方保证某场景必省多少 |
| 原生 DIB＋UpdateLayeredWindow | 小面积精灵、低频变化、已有预渲染帧 | 接口简单但每次内容更新是整窗；不适合把整个桌面当上传面。只移动已有图像可不重新提供源 DC |

**Canvas 依据：** 标准把 Canvas 定义为位图绘图面；设置 width／height 会重置上下文并清空位图，即使赋同值也如此。`resize()` 应在实际像素尺寸变化时才赋值。`drawImage` 可以使用其他 canvas 作为图源，因此静态缓存不需更换渲染技术。[HTML Canvas 标准](https://html.spec.whatwg.org/multipage/canvas.html#the-canvas-element)

**调度建议：** 当前 30fps 门控减少实际绘制，但 rAF 本身仍跟随渲染机会。进入闲置时可取消 rAF，由输入、配置变化、尺寸变化或下次眨眼定时器唤醒；动画活动期仍按时间推进并限制 30fps。这个方案保留帧率无关计算，收益需测主线程唤醒和实际 render 次数。[动画帧调度标准](https://html.spec.whatwg.org/multipage/imagebitmap-and-animations.html#animation-frames)

**原生依据：** Direct2D 官方强调复用昂贵资源、静态场景位图／几何缓存、减少 Flush；DirectComposition 负责硬件合成，可由独立线程处理视觉动画。两者职责不同，不能用“改 Direct2D”一词替代透明呈现链路设计。微软页面对 Windows 10 新设计同时推荐 Windows.UI.Composition 作为替代，需要按项目现有 WinForms／Win32 依赖评估。[Direct2D 性能](https://learn.microsoft.com/en-us/windows/win32/direct2d/improving-direct2d-performance)、[DirectComposition 能力](https://learn.microsoft.com/en-us/windows/win32/directcomp/why-use-directcomposition-)

**Layered 依据：** `UpdateLayeredWindow` 内容更新覆盖整窗，文档建议尽可能保持窗口小；只改位置、形状和内容未变时源 DC 可以为空。不可一边沿用 `SetLayeredWindowAttributes` 一边直接切 ULW：需先正确重置 layered style。[UpdateLayeredWindow](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-updatelayeredwindow)

## 图标 overlay：鼠标与视觉必须分开验证

**官方语义：** 普通 `WS_EX_TRANSPARENT` 条目谈的是同线程兄弟窗口绘制顺序；`HTTRANSPARENT` 也只继续找同线程窗口。这两者单独使用都不是 Explorer 跨线程穿透依据。[扩展窗口样式](https://learn.microsoft.com/en-us/windows/win32/winmsg/extended-window-styles)、[WM_NCHITTEST](https://learn.microsoft.com/en-us/windows/win32/inputdev/wm-nchittest)

**另外两个关键条件：** Layered window 文档明确 `WS_EX_TRANSPARENT` 使鼠标越过该 layered window；禁用子窗不接收用户输入，鼠标消息交给其父窗。`WindowFromPoint` 还会忽略隐藏或禁用窗口。当前 patch 同时符合这些条件；只用一次 WindowFromPoint 得到 ListView 也不足以证明悬停消息全过程正常。[Layered／禁用子窗](https://learn.microsoft.com/en-us/windows/win32/winmsg/window-features)、[EnableWindow](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-enablewindow)、[WindowFromPoint](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-windowfrompoint)

**建议排查顺序（尚未实测）：**

1. 记录 patch 实际 style、父子关系、所属线程，确认运行实例与源码相符。
2. 同坐标分别关闭／开启照明层，检查 Explorer 热项、选中项、tooltip、双击、拖动、空白框选；不能只测试单击。
3. 若热项／选中项正常但高亮视觉受挡，优先缩减／调整 overlay 的视觉覆盖；仅暂停或隐藏热项 patch 是可实验的小改动，需验证成本和状态同步。
4. 若确认事件未到 Explorer，再检查真实命中、capture、线程和消息处理；不要先加 `HTTRANSPARENT`、转发鼠标或注入 Explorer 作为未经证据的修复。

## Raw Input 与框选判定

**官方事实：** `lLastX/Y` 取决于 `usFlags`：相对模式是原始运动；绝对模式是 0…65535 归一化值，且需看是否映射虚拟桌面。Raw Input 不应用系统鼠标速度。`RI_MOUSE_LEFT_BUTTON_DOWN/UP` 是状态边沿；纯按钮包也可能没有运动。[RAWMOUSE 定义](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-rawmouse)

**坐标选择：** `GetMessagePos()` 是最近取出的消息对应的光标屏幕位置，`GetCursorPos()` 是调用时当前位置；不能把两者混称。当前 `(short)` 拆包正确处理负坐标。官方文档未为“单个 WM_INPUT 内的每条设备数据都拥有一一精确对应的 GetMessagePos 坐标”作保证，所以高回报率、队列积压和快速往返拖动仍应有事件日志证明，不能断言改成 GetCursorPos 一定更可靠。[GetMessagePos](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getmessagepos)

**推荐保留的判定状态：** 空白处左键 down 建立候选 → 绝对坐标越过系统 DragSize 后永久标记本次为 drag → up 才发点击或框选；中间其他按钮、桌面失效、暂停／退出需取消。按下和抬起需要一致的屏幕坐标系；背景监听不能夺 Explorer capture。候选是“用户做了空白拖动手势”，并不自动证明 Explorer 实际已进入某种选择模式。

**若研究证明确需严格事件坐标：** `WH_MOUSE_LL` 的 `MSLLHOOKSTRUCT.pt` 是随事件提供的屏幕坐标，另有事件时间和注入标志；它是可评估备选。hook 必须快速复制数据、立即 `CallNextHookEx`，不能在回调里跨进程查询 ListView 或同步调用 WebView2。微软明确警告超时可静默移除，并通常推荐 Raw Input；因此不应仅为“可能更准”就更换现实现。[事件结构](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-msllhookstruct)、[LowLevelMouseProc](https://learn.microsoft.com/en-us/windows/win32/winmsg/lowlevelmouseproc)

**普通鼠标消息的限制：** 自己窗口的 `WM_LBUTTONDOWN` 是该窗口客户区坐标，只有鼠标命中自己或自己持有 capture 才会收到；它不是后台观察 Explorer 框选的替代接口。跨进程观察应与实际目标窗消息区别记录。[WM_LBUTTONDOWN](https://learn.microsoft.com/en-us/windows/win32/inputdev/wm-lbuttondown)

## 后续决策所需证据

只在负责人授权实现后按最小改动推进：先确认性能瓶颈来自 Canvas 路径、browser 基线、合成还是资源持有；再分别比较静态缓存／闲置调度、共享 UDF 原型、原生桌宠原型。每个实验保留同一画质、DPI、尺寸、行为和输入条件。壁纸的全屏动态景观与桌宠的小透明窗口是两种工作负载，不应由桌宠的结果推定整个壁纸都要重写原生。
