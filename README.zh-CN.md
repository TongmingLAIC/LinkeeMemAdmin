<p align="center">
  <strong>LinkeeMemAdmin</strong>
</p>

<p align="center">LinkeeMem 的管理平台 · 团队、成员、访问令牌与记忆治理的控制台</p>

<p align="center">
  配合记忆引擎项目 <a href="https://github.com/TongmingLAIC/LinkeeMem">LinkeeMem（众忆）</a> 使用 · 记忆正文和 MCP 工具都在记忆引擎里
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong>
</p>

<p align="center">
  <a href="#overview">是什么</a> · <a href="#architecture">架构</a> · <a href="#features">能做什么</a> · <a href="#quick-start">快速开始</a> · <a href="docs/快速上手.md">快速上手</a> · <a href="#connect">连接记忆服务</a> · <a href="#workflow">使用流程</a> · <a href="#configuration">运行配置</a> · <a href="#data">数据与安全</a> · <a href="#development">开发与测试</a> · <a href="#faq">常见问题</a> · <a href="#contributing">参与项目</a> · <a href="#contributors">贡献者</a> · <a href="#licensing">许可与商业授权</a> · <a href="#acknowledgements">致谢</a> · <a href="#about">关于我们</a>
</p>

<a id="overview"></a>

## LinkeeMemAdmin 是什么

**LinkeeMemAdmin 是 [LinkeeMem](https://github.com/TongmingLAIC/LinkeeMem) 的管理平台，要和记忆引擎项目 LinkeeMem 一起使用。LinkeeMem 是灵玑（Linkee OS）的记忆能力组件；管理平台负责登记团队、成员和接入端，签发访问令牌，并在记忆服务上登记令牌吊销、跨人授权和经验审批。** 它单独运行，不提供 MCP 工具，离开 LinkeeMem 就没有记忆可管。记忆正文仍在 LinkeeMem 里，平台通过它的 `/admin` 接口管理。

- **不配团队公钥时，用不着这个平台。** 那时 LinkeeMem 就是一套正常的 MCP：本地 stdio 或云端 HTTP 用一把共享令牌，它自己带一个内置页面可以看库里的内容。
- **团队管理是企业增强。** 需要按人、按团队隔离时，把平台的公钥配到 LinkeeMem。配上之后，LinkeeMem 的 HTTP 入口只接受平台签发的令牌；本地 stdio 不经过这道校验。
- **平台不保存记忆正文。** 它的数据库里只有平台账号、团队、成员、接入端、签发记录、跨人授权和操作记录。
- **人员变更有收口。** 移出成员时，平台吊销他未过期的令牌、删除他的接入端、取消涉及他的跨人授权；修改角色或删除接入端时，吊销对应的令牌。
- **个人模式也能管。** LinkeeMem 没有配置团队公钥时，用共享令牌连接，就能在「记忆库」里查看、修改、归档或彻底删除那个库里的记忆。

<a id="architecture"></a>

## 架构

```text
 browser
    |  http://127.0.0.1:8780  (HTTPS from a reverse proxy when shared)
    v
 console/               React 19 + antd 5 single-page app, built into console/dist/,
    |                    served at /console/
    |  same-origin /api, session token in Authorization: Bearer
    v
 linkee_admin/
    app.py     HTTP server, static console, key loading, token minting
    api.py     /api routes
    store.py   one SQLite file
    tokens.py  RS256 signing with the key pair in data/keys/
    engine.py  HTTP client to LinkeeMem
    |
    +-- /admin/*   bearer <admin token>        status, policy, revocations, grants, memories, experiences,
    |                                         overview, shortcuts, kb, db, graph, skills, dream (read-only summaries)
    +-- /mcp       short-lived token minted    memory_save and memory_recall for the playground
    v
 LinkeeMem              memories stay here
```

| 层 | 位置 | 职责 |
| --- | --- | --- |
| 控制台 | `console/` | React 19、antd 5、TanStack Query、React Router，用 Vite 构建。调用同源的 `/api`。 |
| 服务 | `linkee_admin/app.py`、`linkee_admin/api.py` | 用 Python 标准库写的 HTTP 服务：在 `/console/` 下提供控制台，在 `/api` 下提供 JSON 接口。 |
| 签发 | `linkee_admin/tokens.py`、`app.py` | 启动时加载 `data/keys/` 下的 RSA 密钥对，签发 RS256 令牌。 |
| 存储 | `linkee_admin/store.py` | 一个 SQLite 文件，存放账号、团队、成员、接入端、签发记录、跨人授权和操作记录。密码加盐后用 PBKDF2-HMAC-SHA256 保存。 |
| 对接 | `linkee_admin/engine.py` | 调用 LinkeeMem 的 `/admin` 接口；演练时用临时签发的 5 分钟令牌调用 `/mcp`。 |

平台的记忆管理、经验审批、成员记忆和「资料」都依赖 LinkeeMem `/admin` 下的对应接口，请使用 LinkeeMem `master` 上的当前版本。按类型、成员、时间的统计，以及「资料」里的知识库、数据表、图谱、常用语和技能，要带只读汇总接口的 LinkeeMem 才有；版本较旧时这些地方会提示更新，其余页面照常。图谱的全图还要 LinkeeMem 的只读汇总接口支持 `full=1`（带出整张图的实体和关系）；版本较旧时没有全图，搜实体和邻居图照常。

<a id="features"></a>

## 能做什么

| 功能 | 说明 |
| --- | --- |
| 平台账号 | 第一次打开时创建，只有一个。登录后的会话令牌 12 小时有效，放在浏览器的 `sessionStorage` 里，关闭标签页即失效。 |
| 团队 | 新建、搜索。团队标识就是 LinkeeMem 里的库名，创建后不能修改。 |
| 成员与角色 | 添加成员并指定角色：`member`、`admin`、`team_bot`、`ingestor`。人员标识写进令牌，LinkeeMem 按它区分个人记忆。 |
| 接入端与令牌 | 为成员登记接入端（例如 cursor、codex），按接入端签发令牌，有效期 1 到 720 小时。令牌只显示一次，平台不保留令牌正文。所有团队的令牌可以统一查看、筛选和吊销。 |
| 离职与变更 | 移出成员时，平台吊销他未过期的令牌、删除接入端、取消涉及他的跨人授权；修改角色或删除接入端时，吊销对应的令牌。 |
| 跨人阅读 | 成员默认可看团队记忆和自己的个人记忆。需要时授权某个成员查看另一个人的个人记忆。 |
| 团队记忆 | 团队共享的那一层：以团队身份写入一条，再按最多 6 位成员分别召回，并排对比每个人能召回什么；按类型、写入时间和正文筛选列表，查看全文、修改正文、归档和恢复。 |
| 成员记忆 | 每个成员自己的个人层。团队页里左侧按成员切换；「成员记忆」页跨团队列出每位成员和个人记忆的条数，点一行直达那个团队的这个成员。 |
| 成员登录看自己的记忆 | 管理员在团队的「成员」标签给成员设登录密码（至少 8 位，加盐哈希保存；`ingestor` 只采集角色不能登录，不设密码）。成员在登录页选「成员登录」，填团队标识、人员标识和密码进入「我的记忆」：只统计自己可见的记忆（团队共享、自己的个人层、被授权可读的同事的个人层），有类型分布、来源分层、近 30 天新增、近 90 天活跃度、按人分布、召回最多、即将过期、最近写入，以及可筛选的记忆列表和全文详情。成员会话 12 小时有效，只能访问 `/api/member/*`；平台用自己签的 60 秒短时令牌去问 LinkeeMem 的 `/member/*`，身份来自会话而不是请求。改密码或改角色会清掉这个成员已有的登录会话。 |
| 资料 | 每个库除了记忆正文以外的东西：知识库的文档和分块、数据表的结构和行数、图谱的实体和关系（整张图画在一个面板里，按实体类型着色，点一个实体看它的直接关系，也能搜实体；面板可以收起）、常用语与沉淀时机、技能。 |
| 待评测经验 | 查看 LinkeeMem 生成的经验全文，修改后再通过，或驳回。通过时默认同时发布到当前库的技能库，可以取消勾选。未评分的经验在“评分”列显示“—”。 |
| 小组 | 把成员分成小组（如 cs、ops）。成员所在小组写进平台签发的令牌 `groups` 声明，团队记忆的受众按小组名指定；成员移出团队时自动离开所有小组。 |
| 提案与标记 | 团队管理员用 `memory_rollup` 汇总出的团队记忆候选等待通过或驳回；与已有团队记忆冲突时必须选一条旧记忆替换（旧记忆归档）。通过时可以限定受众：全团队、指定成员或指定小组。依据只有一个人的候选会标「单一来源」并默认限定给来源里的人，避免个人结论直接变成全团队记忆。成员用 `memory_flag` 标记的团队记忆可以裁决保留（清掉标记）或归档；成员用 `memory_perspective` 写下的不同视角可以「合并进正文」（可先改写正文）或「忽略」，召回结果里带 `confirmCount` 的多人确认会展示出来。按待审、被标记、已通过、已驳回、全部筛选。 |
| 来源资料 | 交给后台沉淀的资料列表：是什么、处理到哪一步、抽出了几条记忆；可以撤回（默认归档它抽出的记忆，也可以勾选彻底删除）。 |
| 请求追踪 | 记忆服务的工具调用追踪：按工具、调用人、状态、最慢耗时筛选，点开看各阶段耗时。记忆服务没开启追踪时会提示。 |
| 未登记的库 | 团队列表页会提示记忆服务上已有、平台还没登记成团队的库，避免有人直接用 MCP 建库后脱离管理。 |
| 记忆库 | LinkeeMem 没有配置团队公钥时，平台连的是它唯一的那个库：按类型、成员、近 30 天看分布，按类型、层、成员、状态、时间筛选，查看、修改、归档、恢复和彻底删除，也带「资料」。 |
| 侧栏随模式变化 | 个人模式只有「记忆库」和系统两项；团队模式有团队、成员记忆和访问令牌，没有单独的记忆库页。 |
| 策略对齐 | 保存连接或检测连接时，如果 LinkeeMem 上的授权和吊销记录与平台不一致，按平台记录整份写回。 |
| 操作记录 | 平台上的每一次修改都记一行，可以搜索和筛选，最多查看最近 500 条。 |

<a id="quick-start"></a>

## 快速开始

> 第一次接触、想把两个项目一起跑起来给团队用？看 [docs/快速上手.md](docs/快速上手.md)：从启动 LinkeeMem、配置连接、建团队、给成员分配账号和令牌，到日常管理在哪里操作，一步步写全了。下面是简版。

需要 Python 3.11 或更高版本（仓库里的 `.python-version` 指定 3.12），推荐用 [uv](https://docs.astral.sh/uv/) 管理。构建控制台需要 Node.js 和 npm，Vite 7 要求 Node.js 20.19 或 22.12 及以上版本。

```bash
uv sync --locked
cd console
npm ci
npm run build
cd ..
uv run --locked python scripts/run_admin.py
```

- `uv sync --locked` 按 `uv.lock` 安装依赖，并自动准备 Python 和项目里的 `.venv/`。后端只依赖 `cryptography`。
- `npm ci` 按 `package-lock.json` 安装控制台的依赖，`npm run build` 把控制台构建到 `console/dist/`。构建产物不进 Git，由管理平台在 `/console/` 下提供。更新代码后如果 `console/` 有改动，重新构建一次即可，不用重启平台。
- 不用 uv 时，自己建一个虚拟环境，执行 `pip install -e .`，再用这个环境里的 `python` 运行 `scripts/run_admin.py`。

启动后在浏览器打开 <http://127.0.0.1:8780/console/>。第一次打开时创建平台账号，用户名至少 3 位，密码至少 8 位。这个账号只用来登录管理页面，不会写进记忆；账号只有一个，创建后不能再建第二个。访问 <http://127.0.0.1:8780/> 会跳到控制台。按 `Ctrl+C` 停止服务。

### 安装 uv

WSL、Linux 或 macOS：

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"
```

Windows PowerShell：

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

安装后重新打开终端，让安装器配置的 PATH 生效。

<a id="connect"></a>

## 连接记忆服务

平台的记忆功能通过 LinkeeMem 的 HTTP 入口工作。先启动 LinkeeMem 的 HTTP 服务，再在控制台左侧的「记忆服务连接」页填写它的地址和令牌，保存后点「检测连接」。地址默认是 `http://127.0.0.1:8765`。

LinkeeMem 有两种运行方式。页面上把配了团队公钥的那种叫“团队模式”：

| 模式 | LinkeeMem 这一侧 | 「记忆服务连接」里填 | 侧栏和页面 |
| --- | --- | --- | --- |
| 个人模式 | 不配置团队公钥，HTTP 入口用共享令牌 | 共享令牌 `LINKEE_MCP_TOKEN` | 总览、记忆库、记忆服务连接、操作记录 |
| 团队模式 | 设置 `LINKEE_AUTH_PUBLIC_KEY_FILE` 和 `LINKEE_ADMIN_TOKEN` | 管理令牌 `LINKEE_ADMIN_TOKEN` | 总览、团队、成员记忆、访问令牌、记忆服务连接、操作记录 |

令牌至少 16 个字符。两种模式填的都是 LinkeeMem 实际在用的那一个令牌，平台用它调用 LinkeeMem 的 `/admin`。

### 团队模式：把公钥配给 LinkeeMem

平台启动后会在 `data/keys/` 生成一对 RSA 密钥，私钥留在平台本机。在 LinkeeMem 的环境变量或它的 `.env` 文件里配置公钥路径和管理令牌，然后重启 LinkeeMem 的 HTTP 服务：

```text
LINKEE_AUTH_PUBLIC_KEY_FILE=<管理平台>/data/keys/public.pem
LINKEE_ADMIN_TOKEN=<至少 16 个字符>
```

公钥的实际路径可以在「记忆服务连接」页复制，页面会生成上面这两行。

- 配置之后，LinkeeMem 的 `/mcp` 只接受平台签发的令牌，不再使用共享令牌。
- LinkeeMem 的 `/admin` 只接受管理令牌。两者最好放在同一台机器或同一内网里，不要把 `/admin` 挂到公网主机名上。
- 平台签发的令牌是 RS256 JWT，带 `sub`（人员标识）、`ws`（团队）、`role`（角色）、`client`（接入端名称）、`jti`（编号）和有效期。LinkeeMem 用公钥校验签名，并按 `jti` 检查令牌是否已被吊销。

### 个人模式：用共享令牌连接

LinkeeMem 没有配置团队公钥时，把它的共享令牌 `LINKEE_MCP_TOKEN` 填进「记忆服务连接」。连接成功后，侧栏只剩「记忆库」，这一页显示 LinkeeMem 当前库里的记忆：按类型、成员、近 30 天的分布，可以查看、修改、归档、恢复和彻底删除，下面还有这个库的「资料」。个人模式下只有这个库，不启用团队和跨人授权。

连接 LinkeeMem 0.1.1 及以上版本后，在「记忆库」顶部展开「待评测经验」即可查看、修改、通过或驳回。通过时默认发布到当前技能库，取消勾选即可只通过经验。平台从 `/health` 读取版本，连接页显示已报告的版本号。引擎版本较旧或无法确定时，平台隐藏个人审批入口，原有记忆管理功能照常可用。

连接 LinkeeMem 0.1.2 及以上版本后，在团队或个人记忆库的「库设置」里可调整混合召回的团队记忆比例。首次保存前沿用原有排序。打开记忆全文可以置顶或取消置顶。经验详情显示版本、改动摘要和已有的五项评分。「回滚上一版」会恢复同一作者已通过审批的上一版及其技能发布状态，并归档当前版本。

连接 LinkeeMem 0.2.0 及以上版本后，团队的「项目」页可维护成员和负责人。「跨人阅读」可以限定项目、记忆类型和期限，并记录原因。在「操作记录」选择「管理员读取私有记忆」可查看所选团队最近 200 条访问记录。团队和个人库均支持在「术语」页维护词条、导入 Excel 或 CSV 以及选装仓储、应急和制造行业包。详见[升级说明](docs/升级说明.md)。

引擎达到 0.7.0 时，库的「知识库」「数据表」「图谱」页签支持上传、编辑和删除资料：上传文档和 CSV/TSV/Excel 数据表（文档可一次选多个文件，逐个显示进度，失败的可以重试），编辑或删除文档与数据行（数据行按页翻看），查看文档变更历史并撤销某一步，新增或删除图谱关系及其实体关系，或把一个实体并入另一个实体。每次改动都记入平台操作记录，并在引擎的库审计（`/admin/audit`）留一份；「变更记录」页签集中显示待审资料（库设置里打开「成员上传资料先审核」后，非管理员的上传先到这里，管理员通过或驳回）、回收站（已删的文档和整张表可恢复）和资料变更审计（可撤销）。

引擎达到 0.6.0 时，可在库内处理整理建议、查看冲突双方的证据、提交裁决或从历史中撤回。团队页的「离职处理」支持归档资料、导出 JSONL、转交和彻底清除。

引擎达到 0.5.0 时，可在库内按日期浏览事件，按单号查找事件，查看按发生时间排列的来源记录。库设置中的「默认召回内容」可选择记忆、记录、事件和证据，初始为仅记忆。

引擎达到 0.4.0 时，可在团队或个人库的「记录」中按所属人、来源和时间筛选，翻页查看和归档选中的记录。在团队库的「共享审批」中，管理员可通过或拒绝成员将记忆共享给团队的申请。

当团队引擎版本达到 0.3.0 时，在「成员记忆」点击「所属团队与令牌」，可查看同一人员在各团队的角色并签发跨团队令牌。按人员标识关联成员，签发前请核对各团队使用的是同一人的标识。移出任一团队或修改角色会吊销此人的全部跨团队令牌。

两种模式下个人记忆的含义不同，页面上也分开了：个人模式里整个库就是你的；团队模式里个人记忆是每个团队成员自己的一层，要到团队的「成员记忆」标签或者「成员记忆」页去看。团队模式下打开原来的记忆库地址，页面会把你引到这两处。

<a id="workflow"></a>

## 使用流程

团队模式下的日常顺序：

1. **新建团队。** 在「团队」页新建。团队标识就是 LinkeeMem 里的库名。
2. **添加成员。** 进入团队，添加成员并指定角色。人员标识在同一团队内唯一，例如工号或拼音。
3. **登记接入端，签发令牌。** 为成员登记接入端（如 cursor、codex），再按接入端签发令牌，有效期 1 到 720 小时，默认 24 小时。令牌只显示一次，没复制就吊销后重签。把令牌交给智能体时，写在它 MCP 配置的 `Authorization: Bearer <令牌>` 里，写法见 LinkeeMem 仓库的 `integrations/mcp.remote.example.json`。
4. **演练一遍。** 在团队的「团队记忆」标签里以团队身份写入一条共享记忆，再选最多 6 位成员，用同一个问题分别召回，并排对比每个人能看到什么。演练写入的是真实记忆，会留在该团队的库里。
5. **需要时授权跨人阅读。** 在「跨人阅读」里让某个成员可以查看另一个人的个人记忆。
6. **审批经验。** 在「待评测经验」里打开 LinkeeMem 生成的经验全文，可以先修改名称、描述和正文，再通过或驳回。通过后这条经验在 LinkeeMem 里成为团队记忆，默认同时写进团队技能库（抽屉里可以取消勾选，提示里会带技能名，没写成会说明原因）；驳回后归档，不再出现在待评测列表里。
7. **看记忆。** 「团队记忆」标签只列团队共享的那一层，「成员记忆」标签左侧按成员切换，看每个人自己的个人记忆。两处都能按类型、写入时间和正文筛选，点开一条查看全文、修改正文、归档或恢复。归档后召回不再返回这条记忆，之后可以恢复。
8. **看资料。** 「资料」标签里有这个库的知识库、数据表、图谱、常用语与沉淀时机、技能。「图谱」先把整张图画出来，点一个实体，它的直接关系会高亮并列在下面；实体太多时可以缩放和拖动；不看整张图时可以把面板收起，收起后搜实体、看邻居照常。沉淀时机是 LinkeeMem 整个进程的设置，对所有团队生效，在这里改会记进操作记录。

「成员记忆」页跨团队列出每位成员和个人记忆的条数。「访问令牌」页列出所有团队的令牌，按有效、即将到期、已失效筛选并吊销。「操作记录」页记下平台上的每一次修改。

角色在 LinkeeMem 里生效，每次调用时校验：

| 角色 | 页面上的名称 | 能做什么 |
| --- | --- | --- |
| `member` | 成员 | 读团队记忆和自己的个人记忆，写入记到自己名下 |
| `admin` | 团队管理员 | 查看该团队里的全部记忆，可把多人的记忆汇总成团队记忆；还能管理这个团队的资料：查看、回滚和保护工作区版本，调整保留策略和清理，查看和冻结构建，直接写技能库 |
| `team_bot` | 只读团队智能体 | 只读团队记忆 |
| `ingestor` | 只采集 | 只写入，不能召回 |

<a id="configuration"></a>

## 运行配置

三个环境变量配置服务，默认只监听本机 `127.0.0.1:8780`。

| 环境变量 | 默认 | 作用 |
| --- | --- | --- |
| `LINKEE_ADMIN_HOST` | `127.0.0.1` | 监听地址 |
| `LINKEE_ADMIN_PORT` | `8780` | 监听端口 |
| `LINKEE_ADMIN_DATA` | 本目录下的 `data/` | 数据库和密钥目录 |

自定义端口或数据目录时，在命令前设置环境变量：

```bash
LINKEE_ADMIN_PORT=8790 LINKEE_ADMIN_DATA=/path/to/admin-data uv run --locked python scripts/run_admin.py
```

PowerShell 中先设置再启动：

```powershell
$env:LINKEE_ADMIN_PORT = "8790"; $env:LINKEE_ADMIN_DATA = "D:\admin-data"
uv run --locked python scripts/run_admin.py
```

平台直接读取环境变量，不会自动加载 `.env` 文件；请由部署环境传入配置。

### 部署给团队使用

平台的登录和令牌签发都走 HTTP，默认只监听本机。给团队用时，保持 `LINKEE_ADMIN_HOST=127.0.0.1`，由反向代理提供 HTTPS，并只对内网或 VPN 开放，例如 Caddy：

```text
admin.example.com {
    reverse_proxy 127.0.0.1:8780
}
```

平台自己不实现 HTTPS，登录接口也没有做限速和锁定，不要把它直接暴露在公网上。

<a id="data"></a>

## 数据与安全

默认数据库和签发密钥保存在 `data/`，不进入代码仓库。自定义数据目录时，建议使用仓库外的绝对路径。

| 路径 | 内容 |
| --- | --- |
| `data/admin.sqlite` | 平台账号、会话、成员登录会话、连接设置、团队、成员（含登录密码哈希）、接入端、签发记录、跨人授权和操作记录 |
| `data/keys/private.pem` | 签发令牌的私钥，只留在本机 |
| `data/keys/public.pem` | 交给 LinkeeMem 的公钥 |

- **记忆正文不在这里。** 记忆存在 LinkeeMem 里，平台每次都通过它的接口读写。唯一的例外是操作记录：演练写入时，会留下那次写入内容的前 60 个字。
- **`data/` 要当作密钥材料保管。** 管理令牌和会话令牌在数据库里是明文。不要提交进仓库，也不要放进共享的备份。
- **登录。** 密码加盐后用 PBKDF2-HMAC-SHA256 保存（20 万轮）。会话令牌 12 小时有效，控制台把它放在 `sessionStorage` 里，关闭标签页即失效；请求用 `Authorization: Bearer` 头携带令牌，不用 Cookie。
- **令牌只显示一次。** 签发后平台只保留编号、到期时间和吊销状态，不保留令牌正文。管理令牌保存后不再回传给控制台，只显示末尾 4 位，方便核对。
- **备份私钥。** 已签发的令牌都由 `data/keys/private.pem` 签名。私钥丢失或被删除后，平台下次启动会生成一对新密钥：之前签发的令牌全部失效，LinkeeMem 也要换成新的公钥并重启，再给每个接入端重新签发。备份 `data/` 时要带上 `keys/`，并且不要把私钥发给别人。

<a id="development"></a>

## 开发与测试

后端在 `linkee_admin/`，用 Python 标准库的 `unittest` 测试；控制台在 `console/`，用 Vitest 测试，`tsc` 做类型检查。

```bash
uv run --locked python -m unittest discover -s tests -v
cd console
npm test
npm run typecheck
```

后端测试用一个假的 LinkeeMem，不需要真实的记忆服务在运行；控制台测试在 jsdom 里模拟请求。两套测试都不访问外网。

开发控制台时，先启动管理平台，再在 `console/` 执行 `npm run dev`，打开 <http://127.0.0.1:8781>。Vite 会把 `/api` 转给 8780；管理平台在别的地址时，用 `LINKEE_ADMIN_URL` 指定。

<a id="faq"></a>

## 常见问题

- **打开控制台提示「控制台还没有构建」**：在 `console/` 执行 `npm ci`（或 `npm install`）和 `npm run build`，刷新页面即可，不用重启平台。
- **「检测连接」失败**：先确认 LinkeeMem 的 HTTP 服务在运行、地址可达；再确认这里填的令牌和 LinkeeMem 实际使用的完全一致：团队模式是 `LINKEE_ADMIN_TOKEN`，个人模式是 `LINKEE_MCP_TOKEN`。团队模式下还要确认 LinkeeMem 配了 `LINKEE_AUTH_PUBLIC_KEY_FILE`。改了 LinkeeMem 的配置要重启它。
- **智能体用签发的令牌连不上**：确认 LinkeeMem 用的公钥就是这里的 `data/keys/public.pem`，令牌没有过期或被吊销，接入端的团队和成员与签发时一致。
- **「资料」或「成员记忆」提示记忆服务版本较旧**：这两处和按类型、成员、时间的统计用的是 LinkeeMem 较新版本的只读汇总接口。更新 LinkeeMem 后重试，其余页面不受影响。
- **团队模式下找不到「个人记忆库」**：团队模式里个人记忆是每个团队成员自己的一层，不再有单独的一页。到团队的「成员记忆」标签，或者侧栏的「成员记忆」页去看。
- **启动时报端口被占用**：已有一个平台在运行，或端口被别的程序占用。用 `LINKEE_ADMIN_PORT` 换一个端口。

<a id="contributing"></a>

## 参与项目

- **问题与建议**：通过 [GitHub Issues](https://github.com/TongmingLAIC/LinkeeMemAdmin/issues) 提交。
- **代码与文档**：流程和约定与 LinkeeMem 一致，见 LinkeeMem 仓库的 [CONTRIBUTING.md](https://github.com/TongmingLAIC/LinkeeMem/blob/master/CONTRIBUTING.md) 和 [AGENTS.md](https://github.com/TongmingLAIC/LinkeeMem/blob/master/AGENTS.md)。从最新的 `master` 拉出分支，命名成 `<类型>/<简短描述>`，通过 Pull Request 提交。改动行为时同步更新两份 README。
- **提交前自测**：运行[开发与测试](#development)里的三条命令。
- **数据与密钥**：`data/`、`.env`、密钥和令牌不进仓库。公开文档只放通用说明和脱敏的示例。
- **安全报告**：发邮件到 lierlu@tlaic.ac.cn，不要在公开的 Issue 或 Pull Request 里贴出密钥和私有数据。

GitHub 是项目的贡献与评审平台，[Gitee](https://gitee.com/tlaic/LinkeeMemAdmin) 提供镜像，可能滞后。

<a id="contributors"></a>

## 贡献者

<!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
[![All Contributors](https://img.shields.io/badge/all_contributors-3-orange.svg?style=flat-square)](#contributors)
<!-- ALL-CONTRIBUTORS-BADGE:END -->

LinkeeMemAdmin 遵循 [All Contributors 规范](https://allcontributors.org/en/project/specification/requirements/)，记录并认可不同类型和规模的贡献。感谢所有参与项目开发、测试与维护的贡献者。新增或更正署名，可以[提交 Issue](https://github.com/TongmingLAIC/LinkeeMemAdmin/issues)，由维护者更新 [.all-contributorsrc](.all-contributorsrc) 后重新生成两份 README 里的表格。

<!-- ALL-CONTRIBUTORS-LIST:START - Do not remove or modify this section -->
<!-- prettier-ignore-start -->
<!-- markdownlint-disable -->
<table>
  <tbody>
    <tr>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/TongmingLAIC/LinkeeMemAdmin/commits/master/?author=near500"><img src="https://avatars.githubusercontent.com/u/154773143?v=4&size=80" width="80px" height="80px" alt="near500"/><br /><sub><b>near500</b></sub></a><br /><a href="https://github.com/TongmingLAIC/LinkeeMemAdmin/commits/master/?author=near500" title="Code">💻</a> <a href="https://github.com/TongmingLAIC/LinkeeMemAdmin/commits/master/?author=near500" title="Tests">⚠️</a> <a href="https://github.com/TongmingLAIC/LinkeeMemAdmin/commits/master/?author=near500" title="Documentation">📖</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/TongmingLAIC/LinkeeMemAdmin/commits/master/?author=tcmdxc430-rgb"><img src="https://avatars.githubusercontent.com/u/253627334?v=4&size=80" width="80px" height="80px" alt="tcmdxc430-rgb"/><br /><sub><b>tcmdxc430-rgb</b></sub></a><br /><a href="https://github.com/TongmingLAIC/LinkeeMemAdmin/commits/master/?author=tcmdxc430-rgb" title="Code">💻</a> <a href="https://github.com/TongmingLAIC/LinkeeMemAdmin/commits/master/?author=tcmdxc430-rgb" title="Design">🎨</a> <a href="https://github.com/TongmingLAIC/LinkeeMemAdmin/commits/master/?author=tcmdxc430-rgb" title="Tests">⚠️</a> <a href="https://github.com/TongmingLAIC/LinkeeMemAdmin/commits/master/?author=tcmdxc430-rgb" title="Documentation">📖</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/Cosica"><img src="https://avatars.githubusercontent.com/u/63365345?v=4&size=80" width="80px" height="80px" alt="Hanbo Zuo"/><br /><sub><b>Hanbo Zuo</b></sub></a><br /><a href="https://github.com/Cosica" title="Infrastructure (Hosting, Build-Tools, etc)">🚇</a> <a href="https://github.com/Cosica" title="Documentation">📖</a></td>
    </tr>
  </tbody>
</table>

<!-- markdownlint-restore -->
<!-- prettier-ignore-end -->

<!-- ALL-CONTRIBUTORS-LIST:END -->

### AI 开发协作

LinkeeMemAdmin 的开发与文档工作有 AI 编程助手参与，包括 Cursor、ZCode，以及提交记录中以 `Co-Authored-By` 标注的 Claude。相关改动的审阅、验证与接受由提交者和维护者负责。

<a id="licensing"></a>

## 许可与商业授权

**LinkeeMemAdmin 以 Apache-2.0 授权**，全文见 `LICENSE`。允许商业使用、修改和分发（含闭源），条件是附上协议副本、保留声明、说明改动，第三方代码保留原许可。协议不授予项目名称和商标的使用权。使用、集成和商务授权事宜请联系 lierlu@tlaic.ac.cn。团队管理是 LinkeeMem 的企业增强。

授权条款与 [LinkeeMem 仓库](https://github.com/TongmingLAIC/LinkeeMem) 保持一致，那边也是 Apache-2.0，`LICENSE` 和 `LICENSING.md` 里有详细说明。

<a id="acknowledgements"></a>

## 致谢

LinkeeMemAdmin 建立在以下开源项目之上，感谢它们的作者、维护者与社区。各项依赖保留各自的许可证。

| 项目 | 在 LinkeeMemAdmin 中的用途 |
| --- | --- |
| [LinkeeMem](https://github.com/TongmingLAIC/LinkeeMem) | 记忆引擎。平台通过它的 `/admin` 和 `/mcp` 接口工作。 |
| [React](https://react.dev/)、[Ant Design](https://ant.design/)、[TanStack Query](https://tanstack.com/query)、[React Router](https://reactrouter.com/)、[Motion](https://motion.dev/)、[Lucide](https://lucide.dev/) | 控制台的界面、数据请求、路由、动画和图标 |
| [Vite](https://vite.dev/)、[TypeScript](https://www.typescriptlang.org/)、[Vitest](https://vitest.dev/) | 控制台的构建、类型检查和测试 |
| [cryptography](https://cryptography.io/) | 生成 RSA 密钥对和 RS256 签名 |

<a id="about"></a>

## 关于我们

**[通明湖中心](https://tlaic.ac.cn/)**（北京通明湖信息技术应用创新中心）是一家非营利性研究机构，围绕智能体框架共性基础设施开展研究，推动开源开放的操作系统生态。

**[灵玑 OS](https://linkee.tlaic.ac.cn/)** 是通明湖中心组织研发的开源智能体操作系统框架，探索面向人、机、物协作的基础设施与软件形态。LinkeeMem 是灵玑的记忆能力组件，LinkeeMemAdmin 作为它的管理平台，为智能体和协作工作空间提供按人、按团队的记忆隔离与治理。

项目面向研究者、开发者、操作系统厂商与使用者开放协作。项目讨论与贡献通过 [GitHub](https://github.com/TongmingLAIC/LinkeeMemAdmin) 开展；机构与生态信息见[通明湖中心](https://tlaic.ac.cn/)及[灵玑 OS 生态入口](https://linkee.tlaic.ac.cn/)。
