<p align="center">
  <strong>LinkeeMemAdmin</strong>
</p>

<p align="center">The admin platform for LinkeeMem · Teams, members, access tokens and memory governance</p>

<p align="center">
  Works together with the memory engine project <a href="https://github.com/TongmingLAIC/LinkeeMem">LinkeeMem</a> · memory content and MCP tools stay in the engine
</p>

<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="#overview">What it is</a> · <a href="#architecture">Architecture</a> · <a href="#features">Features</a> · <a href="#quick-start">Quick start</a> · <a href="#connect">Connect to LinkeeMem</a> · <a href="#workflow">Workflow</a> · <a href="#configuration">Configuration</a> · <a href="#data">Data and security</a> · <a href="#development">Development and tests</a> · <a href="#faq">FAQ</a> · <a href="#contributing">Contributing</a> · <a href="#contributors">Contributors</a> · <a href="#licensing">Licensing</a> · <a href="#acknowledgements">Acknowledgements</a> · <a href="#about">About us</a>
</p>

<a id="overview"></a>

## What LinkeeMemAdmin is

**LinkeeMemAdmin is the admin platform for [LinkeeMem](https://github.com/TongmingLAIC/LinkeeMem), the memory component of Linkee OS, and is meant to be used together with that memory engine project. It registers teams, members and clients, issues access tokens, and records token revocations, cross-person grants and experience decisions on the memory service.** It runs as a separate process and exposes no MCP tools; without LinkeeMem it has no memories to manage. Memory content stays in LinkeeMem; the platform manages it through LinkeeMem's `/admin` API.

- **Without a team public key, the platform is not needed.** LinkeeMem is then a plain MCP server: local stdio or cloud HTTP with one shared token, and it comes with a built-in page for looking at the library.
- **Team management is an enterprise add-on.** When memories must be isolated per person and per team, give LinkeeMem the platform's public key. From then on the LinkeeMem HTTP endpoint accepts only tokens issued by the platform; local stdio does not go through this check.
- **The platform stores no memory content.** Its database holds the platform account, teams, members, clients, issued tokens, cross-person grants and the audit log.
- **Changes to people are closed out.** Removing a member revokes the member's unexpired tokens, deletes the member's clients and drops grants involving the member. Changing a role or deleting a client revokes the corresponding tokens.
- **Personal mode can be managed too.** When LinkeeMem has no team public key, connect with the shared token to view, edit, archive or permanently delete the memories of that library in the library page.

<a id="architecture"></a>

## Architecture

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

| Layer | Location | Responsibility |
| --- | --- | --- |
| Console | `console/` | React 19, antd 5, TanStack Query and React Router, built with Vite. Calls the same-origin `/api`. |
| Service | `linkee_admin/app.py`, `linkee_admin/api.py` | An HTTP server written with the Python standard library: serves the console under `/console/` and the JSON API under `/api`. |
| Token issuing | `linkee_admin/tokens.py`, `app.py` | Loads the RSA key pair from `data/keys/` at start-up and signs RS256 tokens. |
| Storage | `linkee_admin/store.py` | One SQLite file with the account, teams, members, clients, issued tokens, cross-person grants and the audit log. Passwords are salted and stored with PBKDF2-HMAC-SHA256. |
| Engine link | `linkee_admin/engine.py` | Calls the `/admin` API of LinkeeMem; the playground calls `/mcp` with a temporary 5-minute token. |

The console interface is currently available in Chinese only. Memory management, experience review, member memories and the resources tab depend on the matching routes under LinkeeMem `/admin`; use the current version on the LinkeeMem `master` branch. The statistics by type, person and time, and the knowledge base, tables, graph, shortcuts and skills under resources, need a LinkeeMem that has the read-only summary routes; with an older version those places ask for an update and the rest keeps working. The whole-graph view also needs the read-only summary route of LinkeeMem to accept `full=1` (it returns every entity and relation); with an older version there is no whole graph, and searching entities and the neighbour view keep working.

<a id="features"></a>

## Features

| Feature | What it does |
| --- | --- |
| Platform account | Created on first visit; there is exactly one. The session token after login is valid for 12 hours and kept in the browser's `sessionStorage`, so closing the tab ends it. |
| Teams | Create and search. The team identifier is the library name inside LinkeeMem and cannot be changed later. |
| Members and roles | Add members with a role: `member`, `admin`, `team_bot` or `ingestor`. The person identifier goes into the token; LinkeeMem uses it to tell personal memories apart. |
| Clients and tokens | Register a client for a member (for example cursor or codex), then issue a token for it, valid for 1 to 720 hours. A token is shown once, and the platform keeps no token text. Tokens of all teams can be listed, filtered and revoked in one place. |
| Offboarding and changes | Removing a member revokes the member's unexpired tokens, deletes the clients and drops grants involving the member. Changing a role or deleting a client revokes the corresponding tokens. |
| Cross-person reading | By default a member sees team memories and the member's own personal memories. Grant a member access to another person's personal memories when needed. |
| Team memories | The shared layer of a team: write one memory as the team, then recall for up to 6 members side by side to compare what each of them gets. Filter the list by type, write time and text; view the full text, edit, archive and restore. |
| Member memories | Each member's own personal layer. Switch between members on the left of the team page. The member memories page lists every member across teams with the number of personal memories, and a row leads straight to that member in that team. |
| Member sign-in for their own memories | An admin sets a login password for a member on the team's members tab (at least 8 characters, stored salted and hashed; `ingestor` members cannot sign in and get no password). The member picks "成员登录" on the login page, enters the team identifier, person identifier and password, and lands on "我的记忆": only the memories visible to them (team, their own personal layer, and granted colleagues' personal layers), with a type donut, layer split, 30-day bars, 90-day heatmap, per-person bars, most recalled, expiring soon, recent writes, and a filterable list with full-text details. The member session lasts 12 hours and may only call `/api/member/*`; the platform asks LinkeeMem's `/member/*` with its own 60-second token, so identity comes from the session rather than the request. Changing a member's password or role clears that member's existing login sessions. |
| Resources | What a library holds besides memory text: knowledge base documents and chunks, the columns and row counts of tables, the entities and relations of the graph (the whole graph in one panel, coloured by entity type; click an entity to see its direct relations, or search for one; the panel can be folded away), shortcuts with the sedimentation timing, and skills. |
| Pending experiences | Open the full text of an experience generated by LinkeeMem, edit it, then approve or reject it. Approval publishes a skill in the current library by default. Clear the checkbox to approve only. The score column shows “—” for unscored experiences. |
| Groups | Split members into groups (for example cs, ops). A member's groups go into the `groups` claim of tokens issued by the platform and name the audience of team memories; removing a member drops them from every group. |
| Proposals and flags | Team-memory candidates rolled up by a team admin's `memory_rollup` wait to be approved or rejected; when a candidate conflicts with an existing team memory, one old memory must be picked to supersede (the old one is archived). Approval can narrow the audience: the whole team, named members or named groups. A candidate backed by one person only is marked single-source and defaults to an audience of those people, so one person's conclusion does not become team memory directly. Team memories flagged by members with `memory_flag` can be kept (flag cleared) or archived; perspectives written with `memory_perspective` can be merged into the text (editable first) or dismissed, and confirmations from several people (`confirmCount`) are shown. Filter by pending, flagged, approved, rejected or all. |
| Source materials | Materials handed to background sedimentation: what they are, how far processing got, how many memories they produced; they can be withdrawn (derived memories are archived by default, or permanently deleted when ticked). |
| Request tracing | Tool-call traces recorded by LinkeeMem: filter by tool, caller, status and slowest duration, open one to see the per-stage timings. A hint is shown when tracing is off. |
| Unregistered libraries | The teams page points out libraries that already exist in LinkeeMem but are not registered as teams here, so libraries created directly over MCP do not drift outside management. |
| Library | When LinkeeMem has no team public key, the platform connects to its single library: the distribution by type, person and the last 30 days, filters by type, layer, person, state and time, view, edit, archive, restore and permanently delete, plus the same resources tab. |
| Sidebar follows the mode | Personal mode keeps only the library and the system pages; team mode has teams, member memories and tokens, and no separate library page. |
| Policy reconciliation | When the connection is saved or checked, grants and revocations on LinkeeMem that differ from the platform's records are replaced by the platform's records as a whole. |
| Audit log | Every change made on the platform is one entry. Search and filter, up to the latest 500 entries. |

<a id="quick-start"></a>

## Quick start

> New here and want to run both projects for a team? See [docs/快速上手.md](docs/快速上手.md) (in Chinese): starting LinkeeMem, configuring the connection, creating a team, assigning member accounts and tokens, and where to do day-to-day management, step by step. The short version is below.

Python 3.11 or later is required (`.python-version` in the repository names 3.12); [uv](https://docs.astral.sh/uv/) is the recommended manager. Building the console needs Node.js and npm: Vite 7 requires Node.js 20.19 or 22.12 and later.

```bash
uv sync --locked
cd console
npm ci
npm run build
cd ..
uv run --locked python scripts/run_admin.py
```

- `uv sync --locked` installs the dependencies from `uv.lock` and prepares Python and the project's `.venv/` automatically. The backend's only third-party dependency is `cryptography`.
- `npm ci` installs the console dependencies from `package-lock.json`, and `npm run build` builds the console into `console/dist/`. The build output is not committed; the platform serves it under `/console/`. After pulling changes under `console/`, build again; the platform does not need a restart.
- Without uv, create a virtual environment yourself, run `pip install -e .`, and start `scripts/run_admin.py` with that environment's `python`.

Then open <http://127.0.0.1:8780/console/>. The first visit creates the platform account: a username of at least 3 characters and a password of at least 8 characters. The account only logs into the admin pages and is never written into memory; there is exactly one, and no second one can be created. <http://127.0.0.1:8780/> redirects to the console. Press `Ctrl+C` to stop.

### Install uv

WSL, Linux or macOS:

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"
```

Windows PowerShell:

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

Open a new terminal afterwards so that the PATH configured by the installer takes effect.

<a id="connect"></a>

## Connect to LinkeeMem

The memory features work through the HTTP endpoint of LinkeeMem. Start the LinkeeMem HTTP service first, then open "记忆服务连接" (connection) in the console sidebar, enter its address and token, save and click "检测连接" (check connection). The address defaults to `http://127.0.0.1:8765`.

LinkeeMem runs in two ways. The console calls the one with a team public key "team mode":

| Mode | On the LinkeeMem side | Enter under the connection page | Sidebar and pages |
| --- | --- | --- | --- |
| Personal | No team public key; the HTTP endpoint uses the shared token | The shared token `LINKEE_MCP_TOKEN` | Overview, library, connection, audit |
| Team | `LINKEE_AUTH_PUBLIC_KEY_FILE` and `LINKEE_ADMIN_TOKEN` are set | The admin token `LINKEE_ADMIN_TOKEN` | Overview, teams, member memories, tokens, connection, audit |

Tokens are at least 16 characters. In both modes the value is the token LinkeeMem actually uses; the platform sends it to LinkeeMem's `/admin`.

### Team mode: give LinkeeMem the public key

At start-up the platform generates an RSA key pair under `data/keys/`; the private key stays on the platform's machine. Set the public key path and the admin token in the environment or the `.env` file of LinkeeMem, then restart its HTTP service:

```text
LINKEE_AUTH_PUBLIC_KEY_FILE=<admin platform>/data/keys/public.pem
LINKEE_ADMIN_TOKEN=<at least 16 characters>
```

The connection page shows the actual public key path and prepares these two lines for copying.

- From then on `/mcp` on LinkeeMem accepts only tokens issued by the platform; the shared token is no longer used there.
- `/admin` on LinkeeMem accepts only the admin token. Keep both on the same machine or the same private network, and do not expose `/admin` on a public host name.
- Tokens issued by the platform are RS256 JWTs carrying `sub` (person identifier), `ws` (team), `role`, `client` (client name), `jti` (token id) and the expiry time. LinkeeMem verifies the signature with the public key and checks `jti` against its revocations.

### Personal mode: connect with the shared token

When LinkeeMem has no team public key, enter its shared token `LINKEE_MCP_TOKEN` on the connection page. Once connected, the sidebar keeps only the library, and that page shows the memories of the current LinkeeMem library: the distribution by type, person and the last 30 days, view, edit, archive, restore and permanently delete, with the resources of that library below. Personal mode has one library. Teams and cross-person grants are unavailable.

With LinkeeMem 0.1.1 or later, expand “待评测经验” at the top of the library to view, edit, approve or reject experiences. Approval publishes a skill in the current library by default. Clear the checkbox to approve only. The connection page shows the version reported by `/health`. If the engine is older or its version is unknown, the console hides personal review and keeps the existing memory controls available.

With LinkeeMem 0.1.2 or later, open “库设置” in a team or personal library to set the team memory share for mixed recall. Existing rankings stay in effect until you save this setting. Open a memory to pin or unpin it. An experience shows five quality scores, a version and a summary of changes when available. “回滚上一版” restores the previous approved revision by the same author, including its skill publication state, and archives the current revision.

With LinkeeMem 0.2.0 or later, use “项目” to manage project members and owners. In “跨人阅读”, limit a grant by project, memory type or expiration and record a reason. In “操作记录”, filter by “管理员读取私有记忆” to see the last 200 private reads for a team. Team and personal libraries support glossary editing, Excel and CSV imports and optional industry packs under “术语”. See the [upgrade notes](docs/升级说明.md).

With LinkeeMem 0.7.0 or later, the knowledge base, tables and graph tabs of a library can upload, edit and delete materials: upload documents (several files at once, per-file progress, failed files can be retried) and CSV/TSV/Excel tables, edit or delete documents and table rows (rows are paged), browse a document's change history and undo a step, and add or remove graph relations and entity relations, or merge one entity into another. Each change is recorded in the platform audit log and in the engine's library audit (`/admin/audit`). The "变更记录" (changes) tab shows pending materials (with "成员上传资料先审核" enabled in library settings, non-admin uploads wait here for approval or rejection), the recycle bin (deleted documents and whole tables can be restored), and the material audit log with undo.

With LinkeeMem 0.6.0 or later, review tidy proposals and conflicts in a library, compare source evidence, submit a decision or undo it from history. Team operators can archive a departing member's records, export them as JSONL, transfer them to another team member or purge them.

With LinkeeMem 0.5.0 or later, browse events in a library, look up an order or tracking number, and read the source records in time order. Library settings let you choose the default recall content. The initial selection is memory only.

With LinkeeMem 0.4.0 or later, open the records list in a team or personal library to filter by owner, source and date, page through results and archive selected records. In team libraries, use the share review tab to approve or reject a request to publish a personal memory to the team.

With LinkeeMem 0.3.0 or later in team mode, open “成员记忆” and choose “所属团队与令牌” to review a person’s roles and issue a cross-team token. Confirm that each team uses the same identifier for the same person. Removing a member from any team or changing a role revokes all of that person’s cross-team tokens.

Personal memory means something different in the two modes, and the pages keep them apart. In personal mode the whole library is yours. In team mode a personal memory is one layer that each member of a team owns; it is shown in the member memories tab of the team and on the member memories page. Opening the old library address in team mode leads to both of these.

<a id="workflow"></a>

## Workflow

The usual order in team mode:

1. **Create a team.** On the "团队" (teams) page. The team identifier is the library name inside LinkeeMem.
2. **Add members.** Open the team, add members and assign a role. A person identifier is unique within a team, for example an employee ID or pinyin name.
3. **Register clients and issue tokens.** Register a client for a member (such as cursor or codex), then issue a token for it, valid for 1 to 720 hours, 24 by default. A token is shown once; if it was not copied, revoke it and issue a new one. Hand the token to an agent in the `Authorization: Bearer <token>` header of its MCP configuration, as shown by `integrations/mcp.remote.example.json` in the LinkeeMem repository.
4. **Rehearse once.** In the team's "团队记忆" (team memories) tab, write one shared memory as the team. Then pick up to 6 members and recall with the same question to compare what each of them sees. Rehearsal writes real memories that stay in the team's library.
5. **Grant cross-person reading when needed.** In "跨人阅读", let a member view another person's personal memories.
6. **Review experiences.** In "待评测经验", open the full text of an experience generated by LinkeeMem. Edit its name, description and body first if needed, then approve or reject it. Once approved, the experience becomes a team memory in LinkeeMem and by default is published into the team's skill library as well (untick the box in the drawer to approve only; the notice names the skill, or says why it was not written); once rejected, it is archived and leaves the pending list.
7. **Look at the memories.** The "团队记忆" (team memories) tab lists only the shared layer. The "成员记忆" (member memories) tab switches between members on the left and shows each person's own personal memories. Both filter by type, write time and text, and open a memory to read the full text, edit, archive or restore it. An archived memory is no longer returned by recall and can be restored later.
8. **Look at the resources.** The "资料" (resources) tab holds the knowledge base, tables, graph, shortcuts with the sedimentation timing, and skills of that library. "图谱" (graph) draws the whole graph first; clicking an entity highlights its direct relations and lists them below, and a large graph can be zoomed and dragged; the panel can be folded away, and searching entities and the neighbour view keep working. The sedimentation timing is a setting of the whole LinkeeMem process and applies to every team; changing it here is written to the audit log.

The "成员记忆" (member memories) page lists every member across teams with the number of personal memories. The "访问令牌" (tokens) page lists the tokens of all teams, filtered by active, expiring or ended, with revocation. The "操作记录" (audit) page records every change made on the platform.

Roles take effect in LinkeeMem and are checked on every call:

| Role | Name in the console | What it can do |
| --- | --- | --- |
| `member` | 成员 | Read team memories and the member's own personal memories; writes are recorded under the member's name |
| `admin` | 团队管理员 | See every memory in the team and roll the memories of several people up into team memories; also manage the team's material: view, roll back and protect workspace revisions, set retention and clean up, inspect and freeze builds, and write the skill library directly |
| `team_bot` | 只读团队智能体 | Read team memories only |
| `ingestor` | 只采集 | Write only; cannot recall |

<a id="configuration"></a>

## Configuration

Three environment variables configure the service. By default it listens only on `127.0.0.1:8780`.

| Variable | Default | Effect |
| --- | --- | --- |
| `LINKEE_ADMIN_HOST` | `127.0.0.1` | Listen address |
| `LINKEE_ADMIN_PORT` | `8780` | Listen port |
| `LINKEE_ADMIN_DATA` | `data/` in this directory | Database and key directory |

To use another port or data directory, set the variables before the command:

```bash
LINKEE_ADMIN_PORT=8790 LINKEE_ADMIN_DATA=/path/to/admin-data uv run --locked python scripts/run_admin.py
```

In PowerShell, set them first and then start:

```powershell
$env:LINKEE_ADMIN_PORT = "8790"; $env:LINKEE_ADMIN_DATA = "D:\admin-data"
uv run --locked python scripts/run_admin.py
```

The platform reads environment variables directly and does not load a `.env` file; pass the configuration from the deployment environment.

### Serving a team

Login and token issuing both go over HTTP, and the platform listens only on the local machine by default. To serve a team, keep `LINKEE_ADMIN_HOST=127.0.0.1`, have a reverse proxy provide HTTPS, and open it only to the intranet or a VPN, for example with Caddy:

```text
admin.example.com {
    reverse_proxy 127.0.0.1:8780
}
```

The platform does not implement HTTPS itself, and its login endpoint has no rate limiting or lockout. Do not expose it to the public internet.

<a id="data"></a>

## Data and security

By default the database and the signing keys are kept in `data/`, which is not committed. When using another data directory, prefer an absolute path outside the repository.

| Path | Content |
| --- | --- |
| `data/admin.sqlite` | Platform account, sessions, member login sessions, connection settings, teams, members (with hashed login passwords), clients, issued tokens, cross-person grants and the audit log |
| `data/keys/private.pem` | The private key that signs tokens; it stays on this machine |
| `data/keys/public.pem` | The public key handed to LinkeeMem |

- **Memory content is not here.** Memories live in LinkeeMem, and the platform reads and writes them through its API every time. The one exception is the audit log: a playground write leaves the first 60 characters of what was written.
- **Treat `data/` as key material.** The admin token and the session tokens are stored in the database in plain text. Do not commit them or put them in shared backups.
- **Login.** Passwords are salted and stored with PBKDF2-HMAC-SHA256 (200,000 rounds). The session token is valid for 12 hours; the console keeps it in `sessionStorage`, so closing the tab ends it. Requests carry it in the `Authorization: Bearer` header; no cookie is used.
- **Tokens are shown once.** After issuing, the platform keeps only the token id, expiry time and revocation state, not the token text. The admin token is never sent back to the console once saved; only its last 4 characters are shown for checking.
- **Back up the private key.** Every issued token is signed by `data/keys/private.pem`. If the private key is lost or deleted, the platform generates a new key pair at the next start: all previously issued tokens stop working, LinkeeMem must be given the new public key and restarted, and every client needs a new token. Include `keys/` when backing up `data/`, and never send the private key to anyone.

<a id="development"></a>

## Development and tests

The backend is under `linkee_admin/` and tested with the standard library's `unittest`; the console is under `console/`, tested with Vitest and type-checked with `tsc`.

```bash
uv run --locked python -m unittest discover -s tests -v
cd console
npm test
npm run typecheck
```

The backend tests use a fake LinkeeMem, so no real memory service has to run; the console tests mock requests in jsdom. Neither suite needs external network access.

When working on the console, start the platform first, then run `npm run dev` in `console/` and open <http://127.0.0.1:8781>. Vite forwards `/api` to port 8780; set `LINKEE_ADMIN_URL` when the platform runs elsewhere.

<a id="faq"></a>

## FAQ

- **The console says it has not been built yet.** Run `npm ci` (or `npm install`) and `npm run build` in `console/`, then refresh the page. The platform does not need a restart.
- **"检测连接" (check connection) fails.** Confirm that the LinkeeMem HTTP service is running and reachable, and that the token entered here is exactly the one LinkeeMem uses: `LINKEE_ADMIN_TOKEN` in team mode, `LINKEE_MCP_TOKEN` in personal mode. In team mode also confirm that LinkeeMem has `LINKEE_AUTH_PUBLIC_KEY_FILE` set. Restart LinkeeMem after changing its configuration.
- **An agent cannot connect with an issued token.** Confirm that LinkeeMem uses this platform's `data/keys/public.pem`, that the token has neither expired nor been revoked, and that the client's team and member match what was used when issuing.
- **Resources or member memories say the memory service is too old.** These places and the statistics by type, person and time use read-only summary routes of a newer LinkeeMem. Update LinkeeMem and try again; the other pages are not affected.
- **There is no library page in team mode.** In team mode a personal memory is one layer that each member of a team owns, so there is no separate library page. Use the member memories tab of the team, or the member memories page in the sidebar.
- **Start-up reports that the port is in use.** A platform is already running, or another program uses the port. Use `LINKEE_ADMIN_PORT` to pick another one.

<a id="contributing"></a>

## Contributing

- **Issues and proposals**: submit them through [GitHub Issues](https://github.com/TongmingLAIC/LinkeeMemAdmin/issues).
- **Code and documentation**: the process and conventions follow LinkeeMem; see [CONTRIBUTING.md](https://github.com/TongmingLAIC/LinkeeMem/blob/master/CONTRIBUTING.md) and [AGENTS.md](https://github.com/TongmingLAIC/LinkeeMem/blob/master/AGENTS.md) in the LinkeeMem repository. Branch from the latest `master`, name the branch `<type>/<short-description>`, and submit through a pull request. Update both READMEs when behaviour changes.
- **Check before submitting**: run the three commands under [Development and tests](#development).
- **Data and secrets**: keep `data/`, `.env`, keys and tokens out of the repository. Public documentation contains general instructions and sanitised examples only.
- **Security reports**: write to lierlu@tlaic.ac.cn, and never post keys or private data in a public issue or pull request.

GitHub is the project's platform for contribution and review; [Gitee](https://gitee.com/tlaic/LinkeeMemAdmin) provides a mirror that may lag behind.

<a id="contributors"></a>

## Contributors

<!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
[![All Contributors](https://img.shields.io/badge/all_contributors-3-orange.svg?style=flat-square)](#contributors)
<!-- ALL-CONTRIBUTORS-BADGE:END -->

LinkeeMemAdmin follows the [All Contributors specification](https://allcontributors.org/en/project/specification/requirements/) and recognizes contributions of every type and size. Thanks to everyone who has developed, tested and maintained the project. To add or correct a credit, [open an issue](https://github.com/TongmingLAIC/LinkeeMemAdmin/issues); maintainers update [.all-contributorsrc](.all-contributorsrc) and regenerate the table in both READMEs.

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

### AI development collaboration

AI programming assistants took part in the development and documentation of LinkeeMemAdmin, including Cursor, ZCode and Claude, which is credited as `Co-Authored-By` in the commit history. Submitters and maintainers remain responsible for reviewing, validating and accepting the resulting changes.

<a id="licensing"></a>

## Licensing

**LinkeeMemAdmin is released under the Apache License 2.0**; the full text is in `LICENSE`. You may use, modify and distribute it, including in commercial and closed-source products, provided that you include a copy of the license, keep the notices, state your changes, and leave third-party code under its own license. The license does not grant the use of the project's name or trademarks. For use, integration and commercial licensing, write to lierlu@tlaic.ac.cn; team management is an enterprise add-on of LinkeeMem.

The terms follow the [LinkeeMem repository](https://github.com/TongmingLAIC/LinkeeMem), which is also Apache-2.0; its `LICENSE` and `LICENSING.md` explain them in detail.

<a id="acknowledgements"></a>

## Acknowledgements

LinkeeMemAdmin builds on the following open-source projects. The project thanks their authors, maintainers and communities. Each dependency keeps its own license.

| Project | Use in LinkeeMemAdmin |
| --- | --- |
| [LinkeeMem](https://github.com/TongmingLAIC/LinkeeMem) | The memory engine. The platform works through its `/admin` and `/mcp` endpoints. |
| [React](https://react.dev/), [Ant Design](https://ant.design/), [TanStack Query](https://tanstack.com/query), [React Router](https://reactrouter.com/), [Motion](https://motion.dev/), [Lucide](https://lucide.dev/) | Console interface, data fetching, routing, animation and icons |
| [Vite](https://vite.dev/), [TypeScript](https://www.typescriptlang.org/), [Vitest](https://vitest.dev/) | Console build, type checking and tests |
| [cryptography](https://cryptography.io/) | RSA key pair generation and RS256 signing |

<a id="about"></a>

## About us

**[Tongming Lake Center](https://tlaic.ac.cn/)** (北京通明湖信息技术应用创新中心) is a nonprofit research institution working on shared infrastructure for agent frameworks and an open operating-system ecosystem.

**[Linkee OS](https://linkee.tlaic.ac.cn/)** is an open-source agent operating-system framework led by the center, exploring infrastructure and software for collaboration among people, computing systems and connected things. LinkeeMem is the memory component of Linkee OS, and LinkeeMemAdmin is its admin platform, giving agents and collaborative workspaces memory that is isolated and governed per person and per team.

The project welcomes collaboration with researchers, developers, operating-system vendors and users. Project discussions and contributions take place on [GitHub](https://github.com/TongmingLAIC/LinkeeMemAdmin). Institutional and ecosystem information is available from [Tongming Lake Center](https://tlaic.ac.cn/) and the [Linkee OS ecosystem portal](https://linkee.tlaic.ac.cn/).
