import { useState } from "react";
import { Alert, Button, Drawer, Empty, Input, Select, Tag, Typography } from "antd";
import { RefreshCw } from "lucide-react";
import { useAdmin, formatTime, relativeTime, LoadError, Page, PageHeader, StatRow, type Stat } from "../components/common";
import { KindTag, LayerTag } from "../components/MemoryFacets";
import {
  KINDS, KIND_COLOR,
  type MemberMemory, type MemberMemoryList, type MemberMemorySummary, type MemberOverview,
} from "../api/types";

const ORIGINS: Record<string, string> = { agent: "智能体写入", model: "模型沉淀", import: "导入" };
const LAYERS = [{ value: "", label: "全部层" }, { value: "team", label: "团队共享" }, { value: "member", label: "个人" }];
const SORTS = [{ value: "created", label: "最新写入" }, { value: "updated", label: "最近更新" }, { value: "recall", label: "召回最多" }];

interface Filters { kind: string; layer: string; person: string; sort: string; q: string }
const EMPTY: Filters = { kind: "", layer: "", person: "", sort: "created", q: "" };

/** 成员登录后的「我的记忆」：只看自己可见的记忆，带分布、趋势和记忆列表。 */
export function MemberMemoryPage() {
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [openId, setOpenId] = useState<string>();
  const overview = useAdmin<MemberOverview>("member-overview", "/api/member/overview", { retry: false });
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...filters, limit: 200 })) if (value !== "") params.set(key, String(value));
  const list = useAdmin<MemberMemoryList>("member-memories", `/api/member/memories?${params}`, { retry: false });
  const data = overview.data;
  const patch = (part: Partial<Filters>) => setFilters(current => ({ ...current, ...part }));
  const rows = list.data?.items ?? [];

  const stats: Stat[] = data ? [
    { label: "可见记忆", value: data.total, hint: "团队共享 + 我的 + 被授权可读", gradient: true },
    { label: "团队共享", value: data.layers.team, hint: "已通过审核的团队记忆" },
    { label: "我的个人", value: data.layers.mine, hint: "只有你本人能看" },
    { label: "可查看的他人", value: data.layers.others, hint: data.readable.length ? data.readable.join("、") : "没有被授权的同事" },
    { label: "近 30 天新增", value: data.recent30, hint: "你能看到的记忆" },
    { label: "30 天内过期", value: data.expiring.length, hint: "按 validTo 提醒", alert: data.expiring.length > 0 },
  ] : [];

  return <Page>
    <PageHeader title={`${data?.person ?? "我"} 的记忆`}
      description={data ? `工作空间 ${data.workspace} · 只统计你能看到的记忆${data.readable.length ? ` · 可读同事：${data.readable.join("、")}` : ""}` : "只统计你能看到的记忆。"}
      extra={<Button icon={<RefreshCw size={14} />} loading={overview.isFetching || list.isFetching}
        onClick={() => { void overview.refetch(); void list.refetch(); }}>刷新</Button>} />
    <LoadError error={overview.error} onRetry={() => void overview.refetch()} />
    {data && <StatRow stats={stats} />}
    {data && <div className="split">
      <div className="panel">
        <div className="panel-head"><div><h3>类型分布</h3><p>按记忆类型统计你能看到的记忆</p></div></div>
        <div className="panel-body">{data.total ? <KindDonut byKind={data.byKind} /> : <Empty description="还没有可见的记忆" />}</div>
      </div>
      <div className="panel">
        <div className="panel-head"><div><h3>来源分层</h3><p>团队共享、我的个人、可查看的他人</p></div></div>
        <div className="panel-body">{data.total ? <LayerStack layers={data.layers} total={data.total} /> : <Empty description="还没有可见的记忆" />}</div>
      </div>
    </div>}
    {data && <div className="split">
      <div className="panel">
        <div className="panel-head"><div><h3>近 30 天新增</h3><p>每天新写入且你能看到的记忆条数</p></div></div>
        <div className="panel-body"><TrendBars trend={data.trend} /></div>
      </div>
      <div className="panel">
        <div className="panel-head"><div><h3>近 90 天活跃度</h3><p>每一格是一天，颜色越深写入越多</p></div></div>
        <div className="panel-body"><Heatmap trend={data.trend} /></div>
      </div>
    </div>}
    {data && <div className="split">
      <div className="panel">
        <div className="panel-head"><div><h3>按人分布</h3><p>这些记忆来自谁</p></div></div>
        <div className="panel-body"><PeopleBars rows={data.byPerson} /></div>
      </div>
      <div className="panel">
        <div className="panel-head"><div><h3>召回最多</h3><p>被检索命中次数最高的记忆</p></div></div>
        <div className="panel-body"><MiniList items={data.topRecalled} onOpen={setOpenId} empty="还没有召回记录"
          meta={item => `召回 ${item.recallCount} 次`} /></div>
      </div>
    </div>}
    {data && <div className="split">
      <div className="panel">
        <div className="panel-head"><div><h3>即将过期</h3><p>30 天内到 validTo 的记忆</p></div></div>
        <div className="panel-body"><MiniList items={data.expiring} onOpen={setOpenId} empty="近期没有要过期的记忆"
          meta={item => `到期 ${(item.validTo || "—").slice(0, 10)}`} /></div>
      </div>
      <div className="panel">
        <div className="panel-head"><div><h3>最近写入</h3><p>最新能看到的记忆</p></div></div>
        <div className="panel-body"><MiniList items={data.recent} onOpen={setOpenId} empty="还没有记忆"
          meta={item => relativeTime(item.createdAt)} /></div>
      </div>
    </div>}
    <div className="panel">
      <div className="panel-head"><div><h3>全部记忆</h3><p>共 {list.data?.total ?? 0} 条可见记忆，点开看全文和来源</p></div></div>
      <div className="panel-body">
        <div className="member-filters">
          <Select size="small" value={filters.kind} onChange={kind => patch({ kind })} style={{ width: 112 }}
            options={[{ value: "", label: "全部类型" }, ...KINDS.map(([value, label]) => ({ value, label }))]} />
          <Select size="small" value={filters.layer} onChange={layer => patch({ layer })} style={{ width: 108 }} options={LAYERS} />
          <Select size="small" showSearch allowClear value={filters.person || undefined} placeholder="全部成员" style={{ width: 148 }}
            onChange={person => patch({ person: person ?? "" })} options={(data?.byPerson ?? []).map(row => ({ value: row.person, label: row.person }))} />
          <Select size="small" value={filters.sort} onChange={sort => patch({ sort })} style={{ width: 112 }} options={SORTS} />
          <Input.Search size="small" allowClear placeholder="搜索正文" style={{ width: 220 }} defaultValue={filters.q}
            onSearch={q => patch({ q: q.trim() })} />
        </div>
        {list.error ? <Alert type="error" showIcon message={list.error instanceof Error ? list.error.message : "读取失败"} />
          : rows.length ? <ul className="memory-list">{rows.map(item => (
            <li key={item.id} onClick={() => setOpenId(item.id)}>
              <MemberTags item={item} />
              <span className="memory-text">{item.excerpt}</span>
              <span className="memory-when">{item.validTo ? `到期 ${item.validTo.slice(0, 10)} · ` : ""}写入 {relativeTime(item.createdAt)}</span>
            </li>
          ))}</ul> : <Empty description={list.isLoading ? "加载中…" : "没有符合条件的记忆"} style={{ padding: 24 }} />}
      </div>
    </div>
    <MemberMemoryDrawer itemId={openId} onClose={() => setOpenId(undefined)} />
  </Page>;
}

function MemberTags({ item }: { item: MemberMemorySummary }) {
  return <span className="memory-tags">
    <KindTag kind={item.kind} />
    <LayerTag layer={item.layer} person={item.layer === "member" ? item.person : undefined} />
  </span>;
}

/* ---- 图表 ---- */

function KindDonut({ byKind }: { byKind: Record<string, number> }) {
  const entries = KINDS.map(([key, label]) => ({ key, label, color: KIND_COLOR[key], count: byKind[key] ?? 0 }))
    .filter(entry => entry.count > 0);
  for (const [key, count] of Object.entries(byKind)) {
    if (!KINDS.some(([known]) => known === key)) entries.push({ key, label: key, color: "default", count });
  }
  const total = entries.reduce((sum, entry) => sum + entry.count, 0);
  const radius = 52, circumference = 2 * Math.PI * radius;
  let offset = 0;
  return <div className="kind-donut">
    <svg viewBox="0 0 140 140" role="img" aria-label="记忆类型分布">
      <circle cx="70" cy="70" r={radius} fill="none" stroke="#EEF1F6" strokeWidth="18" />
      {entries.map(entry => {
        const length = total ? (entry.count / total) * circumference : 0;
        const arc = <circle key={entry.key} cx="70" cy="70" r={radius} fill="none" stroke={donutColor(entry.color)}
          strokeWidth="18" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-offset}
          transform="rotate(-90 70 70)"><title>{`${entry.label}：${entry.count} 条`}</title></circle>;
        offset += length;
        return arc;
      })}
      <text x="70" y="66" textAnchor="middle" className="donut-total">{total}</text>
      <text x="70" y="84" textAnchor="middle" className="donut-label">条记忆</text>
    </svg>
    <div className="donut-legend">{entries.map(entry => (
      <div key={entry.key} className="donut-legend-row">
        <i style={{ background: donutColor(entry.color) }} />
        <span>{entry.label}</span>
        <b>{entry.count}</b>
        <small>{total ? `${Math.round((entry.count / total) * 100)}%` : "0%"}</small>
      </div>
    ))}</div>
  </div>;
}

/** antd 的颜色名换成色值，SVG 里用。 */
function donutColor(color: string): string {
  return ({
    blue: "#1677FF", gold: "#D48806", purple: "#722ED1", cyan: "#08979C",
    geekblue: "#1D39C4", volcano: "#D4380D", green: "#389E0D", default: "#94A3B8",
  } as Record<string, string>)[color] ?? "#94A3B8";
}

function LayerStack({ layers, total }: { layers: MemberOverview["layers"]; total: number }) {
  const parts = [
    { label: "团队共享", count: layers.team, color: "#3D6CB8" },
    { label: "我的个人", count: layers.mine, color: "#D48806" },
    { label: "可查看的他人", count: layers.others, color: "#08979C" },
  ];
  return <div className="layer-stack">
    <div className="stack-bar">{parts.map(part => part.count ? <i key={part.label}
      title={`${part.label}：${part.count} 条`} style={{ width: `${total ? (part.count / total) * 100 : 0}%`, background: part.color }} /> : null)}</div>
    <div className="donut-legend">{parts.map(part => (
      <div key={part.label} className="donut-legend-row">
        <i style={{ background: part.color }} /><span>{part.label}</span><b>{part.count}</b>
      </div>
    ))}</div>
  </div>;
}

function TrendBars({ trend }: { trend: MemberOverview["trend"] }) {
  const recent = trend.slice(-30);
  const peak = Math.max(1, ...recent.map(day => day.count));
  const today = recent[recent.length - 1]?.day;
  return <div className="by-day">
    <div className="by-day-bars">{recent.map(day => (
      <div key={day.day} className={`by-day-bar${day.day === today ? " is-today" : ""}`} title={`${day.day}：${day.count} 条`}>
        <i style={{ height: `${Math.round((day.count / peak) * 100)}%` }} />
      </div>
    ))}</div>
    <div className="by-day-axis"><span>{recent[0]?.day.slice(5)}</span><span>近 30 天</span><span>{today?.slice(5)}</span></div>
  </div>;
}

function Heatmap({ trend }: { trend: MemberOverview["trend"] }) {
  const peak = Math.max(1, ...trend.map(day => day.count));
  return <div className="heatmap" aria-label="近 90 天活跃度">
    {trend.map(day => {
      const level = day.count === 0 ? 0 : Math.min(4, Math.ceil((day.count / peak) * 4));
      return <span key={day.day} className={`heat-cell heat-${level}`} title={`${day.day}：${day.count} 条`} />;
    })}
  </div>;
}

function PeopleBars({ rows }: { rows: MemberOverview["byPerson"] }) {
  if (!rows.length) return <Empty description="还没有按人统计的数据" />;
  const peak = rows[0].count || 1;
  return <div className="share-row people-bars">{rows.map(row => (
    <div key={`${row.person}-${row.layer}`} className="people-row">
      <span>{row.person || "未署名"} · {row.layer === "team" ? "团队共享" : "个人"}<b>{row.count}</b></span>
      <div className="share"><i style={{ width: `${Math.round((row.count / peak) * 100)}%` }} /></div>
    </div>
  ))}</div>;
}

function MiniList({ items, onOpen, empty, meta }: {
  items: MemberMemorySummary[]; onOpen: (id: string) => void; empty: string; meta: (item: MemberMemorySummary) => string;
}) {
  if (!items.length) return <Empty description={empty} style={{ padding: 16 }} />;
  return <ul className="memory-list">{items.map(item => (
    <li key={item.id} onClick={() => onOpen(item.id)}>
      <KindTag kind={item.kind} />
      <span className="memory-text">{item.excerpt}</span>
      <span className="memory-when">{meta(item)}</span>
    </li>
  ))}</ul>;
}

/* ---- 详情抽屉 ---- */

function MemberMemoryDrawer({ itemId, onClose }: { itemId?: string; onClose: () => void }) {
  const detail = useAdmin<{ item: MemberMemory }>("member-memory", `/api/member/memory?id=${encodeURIComponent(itemId ?? "")}`, { enabled: !!itemId, retry: false });
  const item = detail.data?.item;
  const kv = (name: string, value?: string | number | null) => value === "" || value === null || value === undefined
    ? null : [<dt key={`${name}-k`}>{name}</dt>, <dd key={`${name}-v`}>{value}</dd>];
  return <Drawer title="记忆详情" width={560} open={!!itemId} onClose={onClose} destroyOnHidden>
    {detail.error ? <Alert type="error" showIcon message={detail.error instanceof Error ? detail.error.message : "读取失败"} />
      : !item ? <Empty description="加载中…" /> : <div className="drawer-section">
        <div className="memory-tags">
          <KindTag kind={item.kind} />
          <LayerTag layer={item.layer} person={item.layer === "member" ? item.person : undefined} />
          {item.validTo ? <Tag bordered={false}>到期 {item.validTo.slice(0, 10)}</Tag> : null}
          {item.audience && (item.audience.persons.length || item.audience.groups.length)
            ? <Tag color="blue" bordered={false}>仅限 {[...item.audience.persons, ...item.audience.groups.map(name => `小组 ${name}`)].join("、")}</Tag> : null}
          {(item.confirmCount ?? 0) > 0 ? <Tag color="green" bordered={false}>{item.confirmCount} 人确认</Tag> : null}
        </div>
        <Typography.Paragraph className="full-text" copyable style={{ whiteSpace: "pre-wrap", margin: 0 }}>{item.content}</Typography.Paragraph>
        <dl className="kv">
          {kv("编号", item.id)}
          {kv("归属人", item.person)}
          {kv("来源", ORIGINS[item.origin] ?? item.origin)}
          {kv("写入时间", formatTime(item.createdAt))}
          {kv("更新时间", formatTime(item.updatedAt))}
          {kv("发生时间", item.occurredAt ? formatTime(Date.parse(item.occurredAt) / 1000) : "")}
          {kv("生效起", item.validFrom ? formatTime(Date.parse(item.validFrom) / 1000) : "")}
          {kv("生效止", item.validTo ? formatTime(Date.parse(item.validTo) / 1000) : "")}
          {kv("召回次数", item.recallCount)}
          {kv("最近召回", formatTime(item.lastRecalledAt))}
          {kv("来源资料数", item.sourceCount)}
          {kv("替代了", item.supersedes)}
          {item.device ? kv("设备", `${item.device.name || item.device.id}（${item.device.type}）`) : null}
        </dl>
        {(item.perspectives ?? []).length > 0 && <div style={{ marginTop: 12 }}>
          <Typography.Text strong>不同视角</Typography.Text>
          {(item.perspectives ?? []).map(view => <div key={view.person} style={{ marginTop: 6, padding: "6px 10px", borderRadius: 6, background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
            <strong>{view.person}</strong>：{view.content}
          </div>)}
        </div>}
      </div>}
  </Drawer>;
}

