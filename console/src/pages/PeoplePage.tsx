import { useState } from "react";
import { Button, Empty, Table, Tag, Typography } from "antd";
import { ArrowRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { CrossClientsDrawer } from "./CrossClientsDrawer";
import type { Overview, Person } from "../api/types";
import { LoadError, Page, PageHeader, RoleTag, StatRow, useAdmin } from "../components/common";

type PersonRow = Person;

/** 所有团队的成员，带着各自个人记忆的条数。个人记忆是团队库里的一层，所以从人出发找记忆要走这一页。 */
export function PeoplePage() {
  const navigate = useNavigate();
  const people = useAdmin<{ items: PersonRow[] }>("people", "/api/people");
  const [person, setPerson] = useState<string>();
  const engine = useAdmin<Overview>("overview", "/api/overview", { retry: false }).data?.engine;
  const enabled = engine?.crossControls && engine.mode === "enterprise";
  const rows = people.data?.items ?? [];
  const known = rows.filter(item => item.personal !== null);
  return <Page>
    <PageHeader title="成员记忆" description="每位成员在各个团队里的个人记忆。点一行进入那个团队，直接看这位成员的个人记忆。" />
    <LoadError error={people.error} onRetry={() => void people.refetch()} />
    <StatRow loading={!people.data} stats={[
      { label: "成员", value: rows.length, gradient: true, hint: `分布在 ${new Set(rows.map(item => item.workspace)).size} 个团队` },
      { label: "有个人记忆的", value: known.filter(item => (item.personal ?? 0) > 0).length },
      { label: "个人记忆合计", value: known.reduce((sum, item) => sum + (item.personal ?? 0), 0), hint: known.length < rows.length ? "有的团队读不到，未计入" : undefined },
    ]} />
    <div className="panel">
      <Table<PersonRow> rowKey={row => `${row.workspace}/${row.person}`} loading={people.isLoading} dataSource={rows}
        pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
        rowClassName="clickable-row" onRow={row => ({ onClick: () => navigate(`/workspaces/${encodeURIComponent(row.workspace)}?tab=member-memory&person=${encodeURIComponent(row.person)}`) })}
        locale={{ emptyText: <Empty description="还没有成员。先在「团队」里新建团队、添加成员。" /> }}
        columns={[
          { title: "团队", key: "workspace", render: (_, row) => <span className="mono">{row.workspaceTitle}</span> },
          { title: "成员", key: "person", render: (_, row) => <div className="cell-title"><strong>{row.displayName}</strong><span className="mono">{row.person}</span></div> },
          { title: "角色", dataIndex: "role", width: 150, render: (role: PersonRow["role"]) => <RoleTag role={role} /> },
          { title: "个人记忆", dataIndex: "personal", width: 110, align: "right",
            render: (personal: number | null) => personal === null ? <Tag bordered={false}>读不到</Tag> : personal === 0 ? <Typography.Text type="secondary">0 条</Typography.Text> : <Tag color="gold" bordered={false}>{personal} 条</Tag> },
          ...(enabled ? [{ title: "人员", key: "teams", render: (_: unknown, row: PersonRow) =>
            <Button type="link" onClick={event => { event.stopPropagation(); setPerson(row.person); }}>所属团队与令牌</Button> }] : []),
          { title: "", key: "go", width: 40, render: () => <ArrowRight size={13} /> },
        ]} />
    </div>
    {enabled && person && <CrossClientsDrawer person={person} onClose={() => setPerson(undefined)} />}
  </Page>;
}
