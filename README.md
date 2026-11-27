# LinkeeMem 管理平台

这是 LinkeeMem 的管理平台。它单独运行，不提供 MCP，也不保存记忆正文。记忆仍在 LinkeeMem 里。平台负责登记团队、成员和客户端，签发访问令牌，并在记忆服务上登记吊销、授权和经验通过。

不配置团队公钥时，记忆服务就是一套正常的 MCP：本地 stdio 或云端 HTTP 用一把共享令牌，不需要这个平台。团队管理是企业增强。需要按人、按团队隔离时，再把公钥配到记忆服务；配上之后，HTTP 入口只接受这里签发的令牌。本地 stdio 不经过这道校验。

## 安装

项目使用 uv 管理 Python 和依赖，通过 `.python-version` 固定使用 Python 3.12。控制台需要 Node.js 20 或更高版本。

### 安装 uv

首次使用时，按 [uv 官方安装说明](https://docs.astral.sh/uv/getting-started/installation/) 安装。已安装 uv 时可以跳过此步骤。

WSL、Linux 或 macOS：

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"
uv --version
```

Windows PowerShell：

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
uv --version
```

安装后重新打开终端，让安装器配置的 PATH 生效。

### 部署项目环境

进入项目目录，按锁文件安装 Python 依赖，再构建控制台：

```bash
cd /path/to/LinkeeMemAdmin
uv sync --locked
cd console
npm install
npm run build
```

如果项目位于其他位置，请相应调整 `cd` 路径。uv 会自动准备 Python 3.12 和 `.venv/` 虚拟环境，无需另外安装系统 Python 或执行 `pip install`。依赖是 `cryptography`，具体版本记录在 `uv.lock` 中。控制台构建到 `console/dist/`，不进入代码仓库；没构建时打开控制台会提示先构建。更新代码后如果 `console/` 有改动，重新执行 `npm run build`。

## 启动

在项目目录执行（Bash 和 PowerShell 写法相同）：

```bash
uv run --locked python scripts/run_admin.py
```

无需激活虚拟环境。启动后在浏览器打开控制台 http://127.0.0.1:8780/console/ ，第一次打开时创建平台账号。这个账号只用来登录管理页面，不会写进记忆。按 `Ctrl+C` 停止服务。

默认只监听本机。http://127.0.0.1:8780/ 会跳到 /console/ 。旧的服务端渲染页面已经停用。

## 控制台

控制台在 `console/` 目录，用 React 19、antd 5、TanStack Query 和 Vite 编写。它调用管理平台的 `/api` JSON 接口，用登录得到的会话令牌做 `Authorization: Bearer` 鉴权。构建产物 `console/dist/` 由管理平台在 `/console/` 下提供。

开发时先启动管理平台，再在 `console/` 执行 `npm run dev`，打开 http://127.0.0.1:8781 。Vite 会把 `/api` 转给 8780；管理平台在别的地址时，用 `LINKEE_ADMIN_URL` 指定。`npm test` 运行前端测试，`npm run typecheck` 做类型检查。

## 运行配置

以下环境变量用于配置服务。默认只监听本机 `127.0.0.1:8780`。

自定义端口或数据目录时，在命令前设置环境变量：

```bash
LINKEE_ADMIN_PORT=8790 LINKEE_ADMIN_DATA=/path/to/admin-data uv run --locked python scripts/run_admin.py
```

PowerShell 中先设置再启动：

```powershell
$env:LINKEE_ADMIN_PORT = "8790"; $env:LINKEE_ADMIN_DATA = "D:\admin-data"
uv run --locked python scripts/run_admin.py
```

| 环境变量 | 默认 | 作用 |
| --- | --- | --- |
| `LINKEE_ADMIN_HOST` | `127.0.0.1` | 监听地址 |
| `LINKEE_ADMIN_PORT` | `8780` | 监听端口 |
| `LINKEE_ADMIN_DATA` | 本目录下的 `data/` | 数据库和密钥目录 |

### 部署到服务器

平台的登录和令牌签发都走 HTTP，默认只监听本机。给团队用时，保持 `LINKEE_ADMIN_HOST=127.0.0.1`，由反向代理提供 HTTPS，并只对内网或 VPN 开放，例如 Caddy：

```text
admin.example.com {
    reverse_proxy 127.0.0.1:8780
}
```

记忆服务的 `/admin` 只给管理平台调用，两者最好在同一台机器或同一内网里，不要把 `/admin` 挂到公网主机名上。

## 连接记忆服务

启动后会在 `data/keys/` 生成一对密钥。私钥留在本机。在记忆服务的环境变量或它的 `.env` 文件里配置公钥路径和管理令牌，然后重启记忆服务：

```text
LINKEE_AUTH_PUBLIC_KEY_FILE=<管理平台>/data/keys/public.pem
LINKEE_ADMIN_TOKEN=<至少 16 个字符>
```

然后在控制台左侧的「记忆服务连接」页填写记忆服务地址和管理令牌，保存后点「检测连接」。地址默认是 `http://127.0.0.1:8765`。管理令牌必须和记忆服务的 `LINKEE_ADMIN_TOKEN` 相同，平台用它调用记忆服务的 `/admin`。

## 页面上做什么

1. 在「团队」页新建团队。团队标识就是记忆服务里的库名。
2. 进入团队，添加成员，并指定角色。
3. 在团队的「记忆」标签里演练：以团队身份写入的是共享记忆，以成员身份写入的是个人记忆；再用同一个问题按几位成员分别召回，对比每个人能看到什么。下方列表按「团队共享」和「个人」标出每条记忆所在的层。
4. 为成员登记接入端（如 cursor、codex），再签发令牌。令牌只显示一次，没复制就吊销后重签。所有团队的令牌也可以在「访问令牌」页统一查看和吊销。
5. 需要时在「跨人阅读」里给某个成员额外查看另一个人的个人记忆。成员默认可看团队记忆和自己的个人记忆。
6. 在「待评测经验」里查看记忆服务生成的经验。通过后，这条经验在记忆服务里成为团队记忆。

「操作记录」页记下平台上的每一次改动。

角色：

| 角色 | 页面上的名称 | 能做的事 |
| --- | --- | --- |
| `member` | 成员 | 读团队记忆和自己的个人记忆，写入记到自己名下 |
| `admin` | 团队管理员 | 查看该团队里的全部记忆 |
| `team_bot` | 只读团队智能体 | 只读团队记忆 |
| `ingestor` | 只采集 | 只写入，不能召回 |

## 数据放在哪里

默认数据库和签发密钥保存在 `data/`，不进入代码仓库。自定义数据目录时，建议使用仓库外的绝对路径。

管理平台直接读取环境变量，不会自动加载 `.env` 文件；请由部署环境传入配置。

| 路径 | 内容 |
| --- | --- |
| `data/admin.sqlite` | 平台账号、团队、成员、客户端、签发记录和操作记录 |
| `data/keys/private.pem` | 签发令牌的私钥，只留在本机 |
| `data/keys/public.pem` | 交给记忆服务的公钥 |

**备份私钥。** 已签发的令牌都由 `data/keys/private.pem` 签名。私钥丢失或被删除后，平台下次启动会生成一对新密钥：之前签发的令牌全部失效，记忆服务也要换成新的公钥并重启，再给每个接入端重新签发。备份 `data/` 时要带上 `keys/`，并且不要把私钥发给别人或提交进仓库。

## 常见问题

- **打开控制台提示「控制台还没有构建」**：在 `console/` 执行 `npm install` 和 `npm run build`，刷新页面即可，不用重启平台。
- **「检测连接」失败**：先确认记忆服务在运行、地址可达；再确认这里填的管理令牌和记忆服务的 `LINKEE_ADMIN_TOKEN` 完全一致，并且记忆服务配了 `LINKEE_AUTH_PUBLIC_KEY_FILE`。改了记忆服务的配置要重启它。
- **智能体用签发的令牌连不上**：确认记忆服务用的公钥就是这里 `data/keys/public.pem`，令牌没有过期或被吊销，接入端的团队标识和成员与签发时一致。
- **启动时报端口被占用**：已有一个平台在运行，或端口被别的程序占用。用 `LINKEE_ADMIN_PORT` 换一个端口。

## 测试

```bash
uv run --locked python -m unittest discover -s tests -v
```

后端测试用一个假的记忆服务，不需要真实的记忆服务在运行。前端测试和类型检查在 `console/` 执行 `npm test` 和 `npm run typecheck`。
