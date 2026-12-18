import { useState } from "react";
import { Alert, Button, Collapse, Result, Space, Tag, Typography } from "antd";
import { RefreshCw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { deviceTypeLabel, type MemoryItem, type MemoryOverview, type Overview } from "../api/types";
import { errorText, LoadError, Page, PageHeader, StatRow, useAdmin } from "../components/common";
import { DimensionViews } from "../components/DimensionViews";
import { ByDayBars, countLabel, emptyFilters, FacetBar, KindStrip, MemoryList, memoryQuery, ShareBar, type MemoryFilters } from "../components/MemoryFacets";
import { TermsPage } from "./EnterprisePages";
import { ExperiencesTab } from "./WorkspaceDetailPage";
import { GovernancePage } from "./GovernancePage";
import { GovernanceSettings } from "./GovernanceSettings";
import { EventsPage } from "./EventsPage";
import { RecordsPage } from "./RecordsPages";
import { LibrarySettingsPage } from "./LibrarySettingsPage";
import { MemoryDrawer } from "./MemoryTab";

/** 个人模式的记忆库：引擎只有这一个库。团队模式下没有这种库，这里把人引到团队和成员记忆去。 */
export function PersonalMemoryPage() {
  const navigate = useNavigate();
  const overview = useAdmin<Overview>("overview", "/api/overview", { retry: false });
  const engine = overview.data?.engine;
  const personal = !!engine?.ok && engine.mode === "personal";
  return <Page>
    <PageHeader title="记忆库" description="记忆服务没有配置团队公钥时，它只有这一个库，大家共用一把令牌。在这里查看、修改、归档、恢复或彻底删除库里的记忆。" />
    <LoadError error={overview.error} onRetry={() => void overview.refetch()} />
    {engine && !engine.ok && <div className="panel"><Result status="warning" title="还没有连通记忆服务"
      subTitle={engine.message || "先填写记忆服务地址和共享令牌（LINKEE_MCP_TOKEN）。"}
      extra={<Button type="primary" onClick={() => navigate("/connection")}>去填写连接</Button>} /></div>}
    {engine?.ok && engine.mode !== "personal" && <div className="panel"><Result status="info" title="当前记忆服务是团队模式"
      subTitle="记忆按团队分库，个人记忆是团队里每个成员自己的一层：本人、被授权跨人阅读的成员和团队管理员能看。"
      extra={<Space>
        <Button type="primary" onClick={() => navigate("/workspaces")}>打开团队列表</Button>
        <Button onClick={() => navigate("/people")}>按成员查看个人记忆</Button>
      </Space>} /></div>}
    {personal && <>
      {engine.personalExperiences && <Collapse destroyOnHidden items={[{
        key: "experiences", label: "待评测经验", children: <ExperiencesTab base="/api/personal" active />,
      }]} />}
      {engine.projectControls && <Collapse destroyOnHidden items={[{
        key: "terms", label: "术语", children: <TermsPage base="/api/personal" />,
      }]} />}
      {engine.governanceControls && <Collapse destroyOnHidden items={[
        { key: "tidy", label: "整理建议", children: <GovernancePage base="/api/personal" /> },
        { key: "conflicts", label: "冲突与历史", children: <GovernancePage base="/api/personal" conflicts /> },
        { key: "governance-settings", label: "治理设置", children: <GovernanceSettings base="/api/personal" /> },
      ]} />}
      {engine.eventControls && <Collapse destroyOnHidden items={[{
        key: "events", label: "事件", children: <EventsPage base="/api/personal" />,
      }]} />}
      {engine.recordControls && <Collapse destroyOnHidden items={[{
        key: "records", label: "记录", children: <RecordsPage base="/api/personal" />,
      }]} />}
      {engine.libraryControls && <Collapse destroyOnHidden items={[{
        key: "settings", label: "库设置", children: <LibrarySettingsPage base="/api/personal" eventControls={engine.eventControls} />,
      }]} />}
      <LibraryBody profile={engine.profile ?? "shared"} />
    </>}
  </Page>;
}

function LibraryBody({ profile }: { profile: string }) {
  const [filters, setFilters] = useState<MemoryFilters>(emptyFilters);
  const [openId, setOpenId] = useState<string>();
  const base = "/api/personal";
  const stats = useAdmin<MemoryOverview>("view-overview-personal", `${base}/view/overview`, { retry: false });
  const list = useAdmin<{ items: MemoryItem[] }>("personal-memories", `${base}/memories?${memoryQuery(filters)}`, { retry: false });
  const rows = list.data?.items ?? [];
  const memory = stats.data?.memories;
  const patch = (part: Partial<MemoryFilters>) => setFilters({ ...filters, ...part });
  return <>
    <LoadError error={stats.error} onRetry={() => void stats.refetch()} />
    <StatRow loading={!stats.data} stats={[
      { label: `库 ${profile} 的记忆`, value: memory?.total ?? 0, hint: memory ? `有效 ${memory.active} · 归档 ${memory.archived}` : undefined, gradient: true },
      { label: "团队共享", value: memory?.byLayer.team ?? 0, hint: "管理员写入，全员可召回" },
      { label: "个人记忆", value: memory?.byLayer.member ?? 0, hint: "记在成员自己名下" },
      { label: "从未召回", value: memory?.recalled.never ?? 0, hint: `累计召回 ${memory?.recalled.calls ?? 0} 次` },
    ]} />
    {memory && <div className="split">
      <div className="panel">
        <div className="panel-head"><div><h3>按类型</h3><p>点一种类型就按它筛选下面的记忆</p></div></div>
        <div className="panel-body"><KindStrip byKind={memory.byKind} active={filters.kind} onPick={kind => patch({ kind })} /></div>
      </div>
      <div className="panel">
        <div className="panel-head"><div><h3>近 30 天写入</h3><p>深色的是今天</p></div></div>
        <div className="panel-body"><ByDayBars byDay={memory.byDay} /><ShareBar label="已建向量的有效记忆" value={memory.vectors.built} total={memory.vectors.total} /></div>
      </div>
    </div>}
    {memory && memory.byPerson.length > 0 && <div className="panel">
      <div className="panel-head"><div><h3>按成员</h3><p>个人层的记忆数，点一个成员就只看他的</p></div></div>
      <div className="panel-body kind-strip">{memory.byPerson.slice(0, 30).map(person => (
        <Tag.CheckableTag key={person.person} checked={filters.person === person.person} className="kind-chip" onChange={() => patch({ person: filters.person === person.person ? "" : person.person })}>
          {person.person}<b>{person.count}</b>
        </Tag.CheckableTag>))}</div>
    </div>}
    {stats.data?.devices && stats.data.devices.length > 0 && <div className="panel">
      <div className="panel-head"><div><h3>接入设备</h3><p>点一台设备就只看它写入的记忆</p></div></div>
      <div className="panel-body kind-strip">{stats.data.devices.slice(0, 30).map(device => (
        <Tag.CheckableTag key={device.id} checked={filters.device === device.id} className="kind-chip" onChange={() => patch({ device: filters.device === device.id ? "" : device.id })}>
          {deviceTypeLabel(device.type)} · {device.name || device.id}<b>{device.memoryCount}</b>
        </Tag.CheckableTag>))}</div>
    </div>}
    <div className="panel">
      <div className="memory-list-head">
        <h3>库里的记忆</h3>
        <span className="spacer" />
        {list.data ? <Typography.Text type="secondary">{countLabel(rows, 500)}</Typography.Text> : null}
        <Button size="small" icon={<RefreshCw size={13} />} loading={list.isFetching} onClick={() => void list.refetch()}>刷新</Button>
      </div>
      <div className="facet-bar-wrap"><FacetBar filters={filters} onChange={patch} people={memory?.byPerson.map(item => item.person) ?? []} devices={stats.data?.devices ?? []} /></div>
      {list.error ? <Alert type="error" showIcon message={errorText(list.error, "读取失败")} /> : <MemoryList items={rows} onOpen={setOpenId} empty="库里还没有记忆" />}
    </div>
    <div className="panel"><DimensionViews base={base} /></div>
    <MemoryDrawer base={base} itemId={openId} onClose={() => setOpenId(undefined)} onOpen={setOpenId} allowHardDelete />
  </>;
}
