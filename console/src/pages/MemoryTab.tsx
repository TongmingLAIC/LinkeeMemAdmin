import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Drawer, Empty, Input, Popconfirm, Select, Space, Statistic, Tag, Typography } from "antd";
import { RefreshCw, Search, Send, Users } from "lucide-react";
import { send } from "../api/client";
import { deviceTypeLabel, type DeviceItem, type Member, type MemoryDetail, type MemoryItem, type Overview, type RecallColumn, type RecallHit } from "../api/types";
import { errorText, formatTime, Mono, relativeTime, RoleTag, useAdmin, useSession } from "../components/common";
import { countLabel, DeviceTag, emptyFilters, FacetBar, LayerTag, memoryQuery, MemoryList, MemoryTags, type MemoryFilters } from "../components/MemoryFacets";

const TEAM = "@team";
const SCOPES: Record<string, string> = { profile: "本库", global: "所有库", session: "会话" };
const seconds = (value: number | string | undefined) =>
  typeof value === "number" ? value : value ? Date.parse(value) / 1000 : undefined;

/** 写操作成功后刷新当前账号下的全部查询。 */
function useWrite() {
  const { message } = App.useApp();
  const client = useQueryClient(), account = useSession()?.user.username;
  return useMutation({
    mutationFn: async (job: { run: () => Promise<unknown>; done: string; after?: () => void }) => {
      await job.run();
      job.after?.();
      return job.done;
    },
    onSuccess: done => { message.success(done); void client.invalidateQueries({ queryKey: [account] }); },
    onError: cause => message.error(errorText(cause, "操作失败")),
  });
}

/* ---- 演练：写一条，再按几位成员的身份分别召回 ---- */

export function RecallPlayground({ base, members, teamOnly }: { base: string; members: Member[]; teamOnly: boolean }) {
  const { message } = App.useApp();
  const client = useQueryClient(), account = useSession()?.user.username;
  const writers = members.filter(item => item.role !== "team_bot");
  const readers = members.filter(item => item.role !== "ingestor");
  const [actor, setActor] = useState(TEAM), [content, setContent] = useState("");
  const [query, setQuery] = useState(""), [people, setPeople] = useState<string[]>();
  const chosen = people ?? readers.slice(0, 3).map(item => item.person);
  const save = useMutation({
    mutationFn: () => send("POST", `${base}/playground/save`, { as: actor, content: content.trim() }),
    onSuccess: () => {
      message.success(actor === TEAM ? "已写入团队共享记忆" : `已写入 ${actor} 的个人记忆`);
      setContent(""); void client.invalidateQueries({ queryKey: [account] });
    },
    onError: cause => message.error(errorText(cause, "写入失败")),
  });
  const recall = useMutation({
    mutationFn: () => send<{ query: string; columns: RecallColumn[] }>("POST", `${base}/playground/recall`, { query: query.trim(), people: chosen }),
    onError: cause => message.error(errorText(cause, "召回失败")),
  });
  return <>
    <div className="memory-grid">
      <section className="memory-card">
        <h3>写入记忆</h3>
        {teamOnly
          ? <p>以团队身份写入的是共享记忆，所有成员都能召回。成员的个人记忆在「成员记忆」里看。</p>
          : <p>以团队身份写入的是共享记忆，所有成员都能召回；以成员身份写入的是个人记忆，只有本人能召回。</p>}
        {!teamOnly ? <Select value={actor} onChange={setActor} style={{ width: "100%" }} options={[
          { value: TEAM, label: <span><Users size={13} style={{ verticalAlign: -2, marginRight: 6 }} />团队共享（管理员写入）</span> },
          ...writers.map(item => ({ value: item.person, label: `${item.display_name} 的个人记忆` })),
        ]} /> : null}
        <Input.TextArea value={content} onChange={event => setContent(event.target.value)} rows={3} maxLength={2000} showCount
          placeholder={actor === TEAM ? "例如：周会改到每周一上午十点" : "例如：我习惯用深色主题，代码缩进 2 个空格"} style={{ marginTop: 10 }} />
        <Button type="primary" icon={<Send size={14} />} disabled={!content.trim()} loading={save.isPending} onClick={() => save.mutate()} style={{ marginTop: 10 }}>写入</Button>
      </section>
      <section className="memory-card">
        <h3>对比召回</h3>
        <p>用同一个问题，分别以几位成员的身份召回，看每个人能看到哪些记忆。</p>
        <Select mode="multiple" value={chosen} onChange={setPeople} maxCount={6} style={{ width: "100%" }} placeholder="选择成员"
          options={readers.map(item => ({ value: item.person, label: item.display_name }))} />
        <Space.Compact style={{ width: "100%", marginTop: 10 }}>
          <Input value={query} onChange={event => setQuery(event.target.value)} placeholder="例如：周会、主题、缩进" onPressEnter={() => query.trim() && chosen.length && recall.mutate()} />
          <Button type="primary" icon={<Search size={14} />} disabled={!query.trim() || !chosen.length} loading={recall.isPending} onClick={() => recall.mutate()}>召回</Button>
        </Space.Compact>
      </section>
    </div>
    {recall.data && <div className="recall-columns">{recall.data.columns.map(column => <div key={column.person} className="recall-column">
      <div className="recall-column-head"><strong>{column.display_name}</strong><Mono>{column.person}</Mono><RoleTag role={column.role} /></div>
      {column.error ? <Alert type="warning" showIcon message={column.error} />
        : column.results?.length ? column.results.map(hit => <RecallCard key={hit.id} hit={hit} />)
          : <Typography.Text type="secondary">没有召回到记忆</Typography.Text>}
    </div>)}</div>}
  </>;
}

function RecallCard({ hit }: { hit: RecallHit }) {
  const when = hit.occurredAt || hit.createdAt;
  return <div className={`recall-card is-${hit.layer}`}>
    <div className="recall-card-meta">
      <LayerTag layer={hit.layer} person={hit.layer === "member" ? hit.person : undefined} />
      <DeviceTag device={hit.device} />
      {typeof hit.score === "number" ? <Tag bordered={false}>分 {hit.score.toFixed(2)}</Tag> : null}
      {!!hit.recallCount ? <Tag bordered={false}>召回 {hit.recallCount} 次</Tag> : null}
      {when ? <time title={when}>{relativeTime(seconds(when))}</time> : null}
    </div>
    <span>{hit.content}</span>
  </div>;
}

/* ---- 详情抽屉 ---- */

interface MemoryDrawerProps {
  base: string; itemId?: string; onClose: () => void;
  allowHardDelete?: boolean;
  /** 点替换链上另一条的编号时调用；不传就只显示编号。 */
  onOpen?: (id: string) => void;
}

export function MemoryDrawer({ base, itemId, onClose, allowHardDelete = false, onOpen }: MemoryDrawerProps) {
  const detail = useAdmin<MemoryDetail>("memory", `${base}/memories/${encodeURIComponent(itemId ?? "")}`, { enabled: !!itemId, retry: false });
  const [draft, setDraft] = useState("");
  useEffect(() => { if (detail.data?.content != null) setDraft(detail.data.content); }, [detail.data?.content, itemId]);
  const item = itemId ?? "";
  const save = useWrite(), archive = useWrite(), restore = useWrite(), remove = useWrite(), pin = useWrite();
  const engine = useAdmin<Overview>("overview", "/api/overview", { enabled: !!itemId, retry: false }).data?.engine;
  const data = detail.data;
  const archived = data?.recordStatus === "archived";
  const lastRecalled = seconds(data?.lastRecalledAt);
  const chain = (id: string) => onOpen
    ? <Button type="link" size="small" className="mono" onClick={() => onOpen(id)}>{id.slice(0, 8)}</Button>
    : <Mono>{id.slice(0, 8)}</Mono>;
  return <Drawer title="记忆全文" open={!!itemId} onClose={onClose} width={560} destroyOnClose
    extra={data && <Space>
      {engine?.libraryControls && !archived && <Button loading={pin.isPending} onClick={() => pin.mutate({
        run: () => send("POST", `${base}/memories/${encodeURIComponent(item)}/pin`, { pinned: !data.pinned }),
        done: data.pinned ? "已取消置顶" : "记忆已置顶",
      })}>{data.pinned ? "取消置顶" : "置顶"}</Button>}
      <Button type="primary" disabled={!draft.trim() || draft === data.content} loading={save.isPending}
        onClick={() => save.mutate({ run: () => send("PUT", `${base}/memories/${encodeURIComponent(item)}`, { content: draft }), done: "正文已保存" })}>保存</Button>
      {archived
        ? <Button loading={restore.isPending} onClick={() => restore.mutate({
          run: () => send("POST", `${base}/memories/${encodeURIComponent(item)}/restore`), done: "已恢复，召回可以再次找到它", after: onClose,
        })}>恢复</Button>
        : <Popconfirm title="归档后召回不再返回这条记忆，之后可以恢复" okText="归档" cancelText="取消"
          onConfirm={() => archive.mutate({ run: () => send("POST", `${base}/memories/${encodeURIComponent(item)}/archive`), done: "已归档，召回不再返回。可以在已归档里恢复。", after: onClose })}>
          <Button danger={!allowHardDelete} loading={archive.isPending}>归档</Button>
        </Popconfirm>}
      {allowHardDelete ? <Popconfirm title="彻底删除后无法恢复" okText="彻底删除" okButtonProps={{ danger: true }} cancelText="取消"
        onConfirm={() => remove.mutate({ run: () => send("DELETE", `${base}/memories/${encodeURIComponent(item)}`), done: "记忆已彻底删除", after: onClose })}>
        <Button danger loading={remove.isPending}>彻底删除</Button>
      </Popconfirm> : null}
    </Space>}>
    {detail.error ? <Alert type="error" showIcon message="读取失败" description={errorText(detail.error, "")} /> : data && <>
      <Space wrap style={{ marginBottom: 12 }}>
        <MemoryTags item={data} />
        <Tag bordered={false} color={data.hasVector ? "success" : "default"}>{data.hasVector ? "已建向量" : "未建向量"}</Tag>
      </Space>
      <Input.TextArea value={draft} onChange={event => setDraft(event.target.value)} rows={14} className="full-text" />
      <dl className="kv" style={{ marginTop: 12 }}>
        <dt>成员</dt><dd>{data.person || "—"}</dd>
        <dt>来源设备</dt><dd>{data.device ? `${deviceTypeLabel(data.device.type)} · ${data.device.name || data.device.id}${data.device.platform ? ` (${data.device.platform})` : ""}` : "—"}</dd>
        <dt>来源智能体</dt><dd>{data.agent || "—"}</dd>
        <dt>范围</dt><dd>{SCOPES[data.scope] || data.scope || "—"}</dd>
        <dt>写入时间</dt><dd>{formatTime(data.createdAt)}</dd>
        <dt>更新时间</dt><dd>{formatTime(data.updatedAt)}</dd>
        <dt>发生时间</dt><dd>{data.occurredAt ? new Date(data.occurredAt).toLocaleString("zh-CN", { hour12: false }) : "—"}</dd>
        <dt>召回</dt><dd>{data.recallCount ?? 0} 次，最近 {lastRecalled ? relativeTime(lastRecalled) : "从未"}</dd>
      </dl>
      {data.supersedes || data.replacedBy ? <Space wrap>
        {data.supersedes ? <>这条替代了 {chain(data.supersedes)}</> : null}
        {data.replacedBy ? <>这条已被 {chain(data.replacedBy)} 替代</> : null}
      </Space> : null}
    </>}
  </Drawer>;
}

/* ---- 团队记忆：只有团队层 ---- */

type OverviewLike = {
  memories: { byLayer: Record<string, number>; byDay: { count: number }[]; byPerson: { person: string; count: number }[] };
  experiences: Record<string, number>;
  devices?: DeviceItem[];
};

export function TeamMemoryTab({ base, members, active }: { base: string; members: Member[]; active: boolean }) {
  const [filters, setFilters] = useState<MemoryFilters>(emptyFilters);
  const [openId, setOpenId] = useState<string>();
  const overview = useAdmin<OverviewLike>(`view-overview-${base}`, `${base}/view/overview`, { enabled: active, retry: false });
  const stats = overview.data;
  const list = useAdmin<{ items: MemoryItem[] }>("memories", `${base}/memories?${memoryQuery(filters, { layer: "team" })}`, { enabled: active, retry: false });
  const rows = list.data?.items ?? [];
  const patch = (part: Partial<MemoryFilters>) => setFilters({ ...filters, ...part });
  return <div className="memory-tab">
    <div className="memory-list-head" style={{ borderTop: 0, paddingTop: 0 }}>
      <Typography.Text type="secondary">团队共享的记忆由团队管理员写入，所有成员都能召回。</Typography.Text>
      <span className="spacer" />
      <Button size="small" icon={<RefreshCw size={13} />} loading={list.isFetching} onClick={() => void list.refetch()}>刷新</Button>
    </div>
    {stats ? <div className="view-stats">
      <Statistic title="团队共享" value={stats.memories.byLayer.team ?? 0} />
      <Statistic title="近 30 天写入（整个库）" value={stats.memories.byDay.reduce((sum, day) => sum + day.count, 0)} />
      <Statistic title="待评测经验" value={stats.experiences.pending ?? 0} />
    </div> : null}
    {members.length ? <RecallPlayground base={base} members={members} teamOnly /> : <Empty style={{ padding: 32 }} description={<span>先添加成员，再演练团队共享和个人记忆。</span>} />}
    <div className="memory-list-head">
      <h3>团队共享的记忆</h3>
      <span className="spacer" />
      {list.data ? <Typography.Text type="secondary">{countLabel(rows, 500)}</Typography.Text> : null}
    </div>
    <div className="facet-bar-wrap"><FacetBar filters={filters} onChange={patch} showLayer={false} showPerson={false} devices={stats?.devices ?? []} /></div>
    {list.error ? <Alert type="error" showIcon message={errorText(list.error, "读取失败")} /> : <MemoryList items={rows} onOpen={setOpenId} empty="还没有团队共享的记忆" />}
    <MemoryDrawer base={base} itemId={openId} onClose={() => setOpenId(undefined)} onOpen={setOpenId} />
  </div>;
}

/* ---- 成员记忆：每个成员自己的个人层 ---- */

export function MemberMemoryTab({ base, members, active, person, onPick }: {
  base: string; members: Member[]; active: boolean; person: string; onPick: (person: string) => void;
}) {
  const [filters, setFilters] = useState<MemoryFilters>(emptyFilters);
  const [openId, setOpenId] = useState<string>();
  const overview = useAdmin<OverviewLike>(`view-overview-${base}`, `${base}/view/overview`, { enabled: active, retry: false });
  const counts = new Map(overview.data?.memories.byPerson.map(item => [item.person, item.count]) ?? []);
  const chosen = members.find(item => item.person === person);
  const list = useAdmin<{ items: MemoryItem[] }>("memories", `${base}/memories?${memoryQuery(filters, { layer: "member", person })}`, { enabled: active, retry: false });
  const rows = list.data?.items ?? [];
  const patch = (part: Partial<MemoryFilters>) => {
    setFilters({ ...filters, ...part });
    // 成员既在左侧列表里选，也可以在筛选条里选，两处是同一个状态。
    if (part.person !== undefined) onPick(part.person);
  };
  return <div className="memory-tab member-pane">
    <aside className="member-list">
      <h3>成员</h3>
      <button type="button" className={`member-item${person === "" ? " is-on" : ""}`} onClick={() => onPick("")}>
        <span>全部成员</span><span>{overview.data ? `${overview.data.memories.byLayer.member ?? 0} 条` : "—"}</span>
      </button>
      {members.map(member => <button type="button" key={member.id} className={`member-item${person === member.person ? " is-on" : ""}`} onClick={() => onPick(member.person)}>
        <span className="cell-title"><strong>{member.display_name}</strong><span className="mono">{member.person}</span></span>
        <span>{overview.data ? `${counts.get(member.person) ?? 0} 条` : "—"}</span>
      </button>)}
      <Typography.Paragraph type="secondary" style={{ margin: "12px 0 0", fontSize: 12 }}>
        个人层的记忆只有本人、被授权跨人阅读的成员和团队管理员能召回。
      </Typography.Paragraph>
    </aside>
    <div className="member-body">
      <div className="memory-list-head">
        <h3>{chosen ? `${chosen.display_name} 的个人记忆` : "全部成员的个人记忆"}</h3>
        <span className="spacer" />
        {list.data ? <Typography.Text type="secondary">{countLabel(rows, 500)}</Typography.Text> : null}
      </div>
      <div className="facet-bar-wrap"><FacetBar filters={{ ...filters, person }} onChange={patch} showLayer={false} people={members.map(item => item.person)} devices={overview.data?.devices ?? []} /></div>
      {list.error ? <Alert type="error" showIcon message={errorText(list.error, "读取失败")} /> : <MemoryList items={rows} onOpen={setOpenId} empty={chosen ? "这位成员还没有个人记忆" : "还没有个人层的记忆"} />}
    </div>
    <MemoryDrawer base={base} itemId={openId} onClose={() => setOpenId(undefined)} onOpen={setOpenId} />
  </div>;
}
