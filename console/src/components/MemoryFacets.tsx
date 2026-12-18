import { useEffect, useState } from "react";
import { Empty, Input, Segmented, Select, Tag } from "antd";
import { Lock, MonitorSmartphone, Users } from "lucide-react";
import { KINDS, KIND_COLOR, deviceTypeLabel, kindLabel, type DayCount, type DeviceInfo, type Layer, type MemoryItem } from "../api/types";
import { relativeTime } from "./common";

/* ---- 筛选条件 ---- */

/** 记忆列表的筛选条件。range 是“最近几天写入”，0 表示不限。device 是来源设备 ID。 */
export interface MemoryFilters {
  kind: string; layer: "" | Layer; person: string; device: string; state: "active" | "archived" | "all"; range: number; sort: string; q: string;
}
export const emptyFilters: MemoryFilters = { kind: "", layer: "", person: "", device: "", state: "active", range: 0, sort: "created", q: "" };
const DAY = 86400;
const RANGES = [{ value: 0, label: "全部时间" }, { value: 7, label: "近 7 天" }, { value: 30, label: "近 30 天" }, { value: 90, label: "近 90 天" }];
const SORTS = [{ value: "created", label: "最新写入" }, { value: "updated", label: "最近更新" }, { value: "recall", label: "召回最多" }];
const STATES = [{ value: "active", label: "有效" }, { value: "archived", label: "已归档" }, { value: "all", label: "全部" }];
const LAYERS = [{ value: "", label: "全部" }, { value: "team", label: "团队共享" }, { value: "member", label: "个人" }];

/** 把筛选条件变成管理平台 /memories 接口的查询串。extra 里同样的键以后写的为准，用来把某个标签固定在一层、一个成员或一台设备上。 */
export function memoryQuery(filters: MemoryFilters, extra: Record<string, string | number> = {}) {
  const params = new URLSearchParams();
  const put = (key: string, value: string | number | null | undefined) => {
    if (value !== "" && value !== null && value !== undefined) params.set(key, String(value));
  };
  put("limit", 500);
  put("kind", filters.kind);
  put("layer", filters.layer);
  put("person", filters.person);
  put("device", filters.device);
  put("state", filters.state);
  put("sort", filters.sort);
  put("q", filters.q.trim());
  if (filters.range) put("since", Math.floor(Date.now() / 1000) - filters.range * DAY);
  for (const [key, value] of Object.entries(extra)) put(key, value);
  return params.toString();
}

/* ---- 小零件 ---- */

export function KindTag({ kind }: { kind: string }) {
  return <Tag color={KIND_COLOR[kind] ?? "default"} bordered={false}>{kindLabel(kind)}</Tag>;
}

/** 团队层所有成员可见；个人层只有本人（和被授权的人、团队管理员）可见。 */
export function LayerTag({ layer, person }: { layer: Layer; person?: string }) {
  return layer === "team"
    ? <Tag color="blue" bordered={false} icon={<Users size={11} style={{ marginRight: 4, verticalAlign: -1 }} />}>团队共享</Tag>
    : <Tag color="gold" bordered={false} icon={<Lock size={11} style={{ marginRight: 4, verticalAlign: -1 }} />}>个人{person ? ` · ${person}` : ""}</Tag>;
}

/** 这条记忆来自哪台设备。老记录和没报设备的调用没有这个标签。 */
export function DeviceTag({ device }: { device?: DeviceInfo }) {
  if (!device?.id) return null;
  const label = deviceTypeLabel(device.type), name = device.name && device.name !== device.id ? device.name : "";
  return <Tag color="cyan" bordered={false} icon={<MonitorSmartphone size={11} style={{ marginRight: 4, verticalAlign: -1 }} />}
    title={[device.id, device.platform].filter(Boolean).join(" · ")}>{label}{name ? ` · ${name}` : ""}</Tag>;
}

const REVIEW: Record<string, { label: string; color: string }> = {
  pending: { label: "待评测", color: "warning" }, approved: { label: "已通过", color: "success" }, rejected: { label: "已驳回", color: "default" },
};

export function MemoryTags({ item }: { item: MemoryItem }) {
  return <span className="memory-tags">
    {item.pinned && <Tag color="gold" bordered={false}>已置顶</Tag>}
    <KindTag kind={item.kind} />
    <LayerTag layer={item.layer} person={item.layer === "member" ? item.person : undefined} />
    <DeviceTag device={item.device} />
    {item.kind === "experience" && item.status && REVIEW[item.status] ? <Tag color={REVIEW[item.status].color} bordered={false}>{REVIEW[item.status].label}</Tag> : null}
    {item.recordStatus === "archived" ? <Tag bordered={false}>已归档</Tag> : null}
  </span>;
}

/* ---- 筛选条 ---- */

interface FacetBarProps {
  filters: MemoryFilters;
  onChange: (patch: Partial<MemoryFilters>) => void;
  people?: string[];
  /** 这个库里接入过的设备，用来按来源筛选。不传就没有这个筛选项。 */
  devices?: DeviceInfo[];
  showLayer?: boolean;
  showPerson?: boolean;
  showDevice?: boolean;
}

/** 类型、层、成员、设备、状态、写入时间和排序。搜索框按回车或点按钮才生效，不逐字发请求。 */
export function FacetBar({ filters, onChange, people = [], devices = [], showLayer = true, showPerson = true, showDevice = true }: FacetBarProps) {
  const [draft, setDraft] = useState(filters.q);
  useEffect(() => setDraft(filters.q), [filters.q]);
  const picked = devices.find(item => item.id === filters.device);
  const deviceOptions = [
    ...(picked ? [] : filters.device ? [{ value: filters.device, label: filters.device }] : []),
    ...devices.map(item => ({ value: item.id, label: `${deviceTypeLabel(item.type)} · ${item.name || item.id}` })),
  ];
  return <div className="facet-bar">
    <Select size="small" value={filters.kind} onChange={kind => onChange({ kind })} style={{ width: 112 }}
      options={[{ value: "", label: "全部类型" }, ...KINDS.map(([value, label]) => ({ value, label }))]} />
    {showLayer ? <Select size="small" value={filters.layer} onChange={layer => onChange({ layer })} style={{ width: 108 }} options={LAYERS} /> : null}
    {showPerson ? <Select size="small" showSearch allowClear value={filters.person || undefined} placeholder="全部成员" style={{ width: 148 }}
      onChange={person => onChange({ person: person ?? "" })} options={people.map(person => ({ value: person, label: person }))} /> : null}
    {showDevice ? <Select size="small" allowClear value={filters.device || undefined} placeholder="全部设备" style={{ width: 168 }}
      onChange={device => onChange({ device: device ?? "" })} options={deviceOptions} /> : null}
    <Segmented size="small" value={filters.state} onChange={state => onChange({ state: state as MemoryFilters["state"] })} options={STATES} />
    <Select size="small" value={filters.range} onChange={range => onChange({ range })} style={{ width: 104 }} options={RANGES} />
    <Select size="small" value={filters.sort} onChange={sort => onChange({ sort })} style={{ width: 112 }} options={SORTS} />
    <Input.Search size="small" allowClear placeholder="搜索正文" style={{ width: 200 }} value={draft} onChange={event => setDraft(event.target.value)}
      onSearch={value => onChange({ q: value.trim() })} />
  </div>;
}

/* ---- 统计 ---- */

/** 七个类型一排，带数量；点一个就按它筛，再点一次取消。 */
export function KindStrip({ byKind, active, onPick }: { byKind: Record<string, number>; active: string; onPick: (kind: string) => void }) {
  return <div className="kind-strip">{KINDS.map(([kind, label]) => {
    const on = active === kind;
    return <Tag.CheckableTag key={kind} checked={on} className="kind-chip" onChange={() => onPick(on ? "" : kind)}>
      {label}<b>{byKind[kind] ?? 0}</b>
    </Tag.CheckableTag>;
  })}</div>;
}

/** 近 30 天每天写了几条。纯 CSS 的小柱子，不引图表库。 */
export function ByDayBars({ byDay }: { byDay: DayCount[] }) {
  const peak = Math.max(1, ...byDay.map(day => day.count));
  const today = byDay[byDay.length - 1]?.day;
  return <div className="by-day">
    <div className="by-day-bars">{byDay.map(day => (
      <div key={day.day} className={`by-day-bar${day.day === today ? " is-today" : ""}`} title={`${day.day}：${day.count} 条`}>
        <i style={{ height: `${Math.round((day.count / peak) * 100)}%` }} />
      </div>
    ))}</div>
    <div className="by-day-axis"><span>{byDay[0]?.day.slice(5)}</span><span>今天</span></div>
  </div>;
}

/** 一条占比条，例如“已建向量 80 / 100”。 */
export function ShareBar({ label, value, total }: { label: string; value: number; total: number }) {
  const percent = total ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return <div className="share-row">
    <span>{label} {value} / {total || 0}</span>
    <div className="share"><i style={{ width: `${percent}%` }} /></div>
  </div>;
}

/* ---- 列表 ---- */

interface MemoryListProps { items: MemoryItem[]; onOpen: (id: string) => void; empty?: string }

export function MemoryList({ items, onOpen, empty = "没有符合条件的记忆" }: MemoryListProps) {
  if (!items.length) return <Empty description={empty} style={{ padding: 24 }} />;
  return <ul className="memory-list">{items.map(item => (
    <li key={item.id} onClick={() => onOpen(item.id)}>
      <MemoryTags item={item} />
      <span className="memory-text">{item.excerpt}{item.recallCount ? ` · 召回 ${item.recallCount} 次` : ""}</span>
      <span className="memory-when">{item.occurredAt ? `发生 ${item.occurredAt.slice(0, 10)} · ` : ""}写入 {relativeTime(item.createdAt)}</span>
    </li>
  ))}</ul>;
}

export function countLabel(items: unknown[], limit: number) {
  return `${items.length} 条${items.length >= limit ? "（已达单次上限，请缩小筛选范围）" : ""}`;
}
