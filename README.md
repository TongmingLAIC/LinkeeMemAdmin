# LinkeeMem 管理平台

这是 LinkeeMem 的管理平台。它单独运行，不提供 MCP，也不保存记忆正文。记忆仍在 LinkeeMem 里。平台负责登记团队、成员和客户端，签发访问令牌，并在记忆服务上登记吊销、授权和经验通过。

不配置团队公钥时，记忆服务就是一套正常的 MCP：本地 stdio 或云端 HTTP 用一把共享令牌，不需要这个平台。团队管理是企业增强。需要按人、按团队隔离时，再把公钥配到记忆服务；配上之后，HTTP 入口只接受这里签发的令牌。本地 stdio 不经过这道校验。

## 安装

需要 Python 3.11 或更高版本。在本目录执行：

```bash
pip install -e .
```

依赖是 `cryptography`。

## 启动

```bash
py -3 scripts/run_admin.py
```

默认只监听本机。控制台在 http://127.0.0.1:8780/console/ ，第一次打开时创建平台账号。这个账号只用来登录管理页面，不会写进记忆。http://127.0.0.1:8780/ 仍保留一套不需要构建的简版页面。

## 控制台

控制台在 `console/` 目录，用 React 19、antd 5、TanStack Query 和 Vite 编写，设计规范和技术栈沿用 leenexus-console。它调用管理平台的 `/api` JSON 接口，用登录得到的会话令牌做 `Authorization: Bearer` 鉴权。构建产物 `console/dist/` 由管理平台在 `/console/` 下提供，不进入代码仓库。

需要 Node.js 20 或更高版本。第一次使用前构建：

```bash
cd console
npm install
npm run build
```

开发时先启动管理平台，再在 `console/` 执行 `npm run dev`，打开 http://127.0.0.1:8781 。Vite 会把 `/api` 转给 8780；管理平台在别的地址时，用 `LINKEE_ADMIN_URL` 指定。`npm test` 运行前端测试，`npm run typecheck` 做类型检查。

| 环境变量 | 默认 | 作用 |
| --- | --- | --- |
| `LINKEE_ADMIN_HOST` | `127.0.0.1` | 监听地址 |
| `LINKEE_ADMIN_PORT` | `8780` | 监听端口 |
| `LINKEE_ADMIN_DATA` | 本目录下的 `data/` | 数据库和密钥目录 |

## 连接记忆服务

启动后会在 `data/keys/` 生成一对密钥。私钥留在本机。把公钥路径配到记忆服务：

```text
LINKEE_AUTH_PUBLIC_KEY_FILE=<管理平台>/data/keys/public.pem
LINKEE_ADMIN_TOKEN=<至少 16 个字符>
```

然后在管理平台首页填写记忆服务地址和管理令牌。地址默认是 `http://127.0.0.1:8765`。管理令牌必须和记忆服务的 `LINKEE_ADMIN_TOKEN` 相同，平台用它调用记忆服务的 `/admin`。

## 页面上做什么

1. 新建团队。团队标识就是记忆服务里的库名。
2. 添加成员，并指定角色。
3. 为成员登记客户端，再签发令牌。令牌只显示一次，没复制就吊销后重签。
4. 需要时给某个成员额外查看另一个人的个人记忆。成员默认可看团队记忆和自己的个人记忆。
5. 查看待评测经验。通过后，这条经验在记忆服务里成为团队记忆。

角色：

| 角色 | 页面上的名称 | 能做的事 |
| --- | --- | --- |
| `member` | 成员 | 读团队记忆和自己的个人记忆，写入记到自己名下 |
| `admin` | 团队管理员 | 查看该团队里的全部记忆 |
| `team_bot` | 只读团队智能体 | 只读团队记忆 |
| `ingestor` | 只采集 | 只写入，不能召回 |

## 数据放在哪里

`data/` 不进入代码仓库。

| 路径 | 内容 |
| --- | --- |
| `data/admin.sqlite` | 平台账号、团队、成员、客户端、签发记录和操作记录 |
| `data/keys/private.pem` | 签发令牌的私钥，只留在本机 |
| `data/keys/public.pem` | 交给记忆服务的公钥 |
