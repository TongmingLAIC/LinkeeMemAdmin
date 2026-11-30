import { useQueryClient } from "@tanstack/react-query";
import { Button, Empty, Space, Table, Typography } from "antd";
import { ArrowRight, RefreshCw } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import type { MemoryOverview, Overview, WorkspaceSummary } from "../api/types";
import { formatTime, Health, LoadError, Mono, Page, PageHeader, relativeTime, StatRow, useAdmin, useSession } from "../components/common";

export function OverviewPage() {
  const overview = useAdmin<Overview>("overview", "/api/overview");
  const client = useQueryClient(), account = useSession()?.user.username;
  const navigate = useNavigate();
  const data = overview.data, engine = data?.engine;
  const totals = data?.totals;
  const personal = engine?.ok && engine.mode === "personal";
  const library = useAdmin<MemoryOverview>("view-overview-personal", "/api/personal/view/overview", { enabled: !!personal, retry: false });
  // 个人模式只有一个库；团队模式是各个团队库的和。
  const memories = personal
    ? library.data?.memories.total ?? null
    : (data?.workspaces ?? []).reduce<number | null>((sum, row) => sum === null || row.memories == null ? null : sum + row.memories, 0);

  return <Page>
    <PageHeader title="总览" description="管理平台只保存团队、成员、接入端和签发记录。记忆正文在 LinkeeMem 里，平台通过管理令牌调用它的 /admin 接口。"
      extra={<Button icon={<RefreshCw size={14} />} loading={overview.isFetching} onClick={() => void client.invalidateQueries({ queryKey: [account] })}>刷新</Button>} />
    <LoadError error={overview.error} onRetry={() => void overview.refetch()} />
    <StatRow loading={!data} stats={[
      { label: "团队", value: totals?.workspaces ?? 0, hint: "每个团队对应记忆服务里的一个库", gradient: true },
      { label: "成员", value: totals?.members ?? 0, hint: `${totals?.clients ?? 0} 个接入端` },
      { label: "有效令牌", value: totals?.activeTokens ?? 0, hint: "未吊销且未过期" },
      { label: "即将到期", value: totals?.expiringTokens ?? 0, hint: "24 小时内到期", alert: !!totals?.expiringTokens },
    ]} />

    <div className="split">
      <div className="panel">
        <div className="panel-head">
          <div><h3>记忆服务</h3><p>配上公钥后，记忆服务的 HTTP 入口只接受这里签发的令牌。</p></div>
          {engine && <Health ok={engine.ok} />}
        </div>
        <div className="panel-body">
          <dl className="kv">
            <dt>地址</dt><dd><Mono>{engine?.url ?? "—"}</Mono></dd>
            <dt>管理令牌</dt><dd>{engine ? engine.hasToken ? "已填写" : <Typography.Text type="warning">未填写</Typography.Text> : "—"}</dd>
            {engine?.ok ? <>
              <dt>运行模式</dt><dd>{personal
                ? <span>个人模式（库 <Mono>{engine.profile ?? "shared"}</Mono>），<Link to="/personal">打开记忆库</Link></span>
                : <span>团队模式，{engine.grants} 条授权，{engine.revoked} 条吊销，<Link to="/people">按成员看个人记忆</Link></span>}</dd>
              <dt>记忆</dt><dd>{memories === null ? "读不到" : <>{memories} 条{personal ? "" : `，分在 ${data?.workspaces.length ?? 0} 个团队`}</>}</dd></>
              : engine && <><dt>原因</dt><dd><Typography.Text type="danger">{engine.message}</Typography.Text></dd></>}
          </dl>
          <Space style={{ marginTop: 14 }}>
            <Button type="primary" ghost onClick={() => navigate("/connection")}>修改连接</Button>
          </Space>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head"><div><h3>最近操作</h3></div><Link to="/audit">全部 <ArrowRight size={12} /></Link></div>
        {data?.audit.length ? <ul className="audit-list">{data.audit.map((entry, index) => <li key={index}>
          <span className="audit-action">{entry.action}</span>
          <span className="audit-detail" title={entry.detail}>{entry.detail}</span>
          <time title={formatTime(entry.created_at)}>{relativeTime(entry.created_at)}</time>
        </li>)}</ul> : <p className="empty-line">{data ? "还没有操作。" : "加载中…"}</p>}
      </div>
    </div>

    <div className="panel">
      <div className="panel-head"><div><h3>团队</h3><p>点击进入团队，管理成员、接入端、令牌和授权。</p></div>
        <Link to="/workspaces">管理团队 <ArrowRight size={12} /></Link></div>
      <Table<WorkspaceSummary> rowKey="name" loading={overview.isLoading} dataSource={data?.workspaces ?? []} pagination={false}
        rowClassName="clickable-row" onRow={row => ({ onClick: () => navigate(`/workspaces/${encodeURIComponent(row.name)}`) })}
        locale={{ emptyText: <Empty description={<span>还没有团队，<Link to="/workspaces?create=1">新建一个</Link></span>} /> }}
        columns={[
          { title: "团队", key: "name", render: (_, row) => <div className="cell-title"><strong>{row.title}</strong><span className="mono">{row.name}</span></div> },
          { title: "记忆", dataIndex: "memories", width: 90, align: "right", render: (value: number | null | undefined) => value == null ? "—" : value },
          { title: "成员", dataIndex: "members", width: 90, align: "right" },
          { title: "接入端", dataIndex: "clients", width: 90, align: "right" },
          { title: "有效令牌", dataIndex: "activeTokens", width: 100, align: "right" },
          { title: "跨人授权", dataIndex: "grants", width: 100, align: "right" },
        ]} />
    </div>
  </Page>;
}
