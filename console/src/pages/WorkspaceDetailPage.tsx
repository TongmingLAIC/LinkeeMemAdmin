import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Checkbox, Drawer, Empty, Form, Input, Modal, Popconfirm, Result, Select, Space, Table, Tabs, Tag, Tooltip, Typography } from "antd";
import { ArrowRight, KeyRound, Plus, RefreshCw } from "lucide-react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError, send } from "../api/client";
import { KINDS, kindLabel, type Grant, type ProjectList, DEVICE_TYPES, deviceTypeLabel, type ApproveResult, type Audience, type Client, type DeviceLayer, type DeviceType, type Experience, type IssuedToken, type Member, type MemberGroup, type Overview, type Perspective, type Role, type TeamProposal, type TeamProposalsView, type WorkspaceDetail } from "../api/types";
import { errorText, formatTime, LoadError, Mono, Page, PageHeader, relativeTime, RoleTag, roleOptions, StatRow, TokenStateTag, tokenState, untilTime, useAdmin, useSession } from "../components/common";
import { IssueTokenModal } from "../components/TokenModals";
import { DimensionViews } from "../components/DimensionViews";
import { KindTag } from "../components/MemoryFacets";
import { ProjectsPage, TermsPage } from "./EnterprisePages";
import { DeparturesPage } from "./DeparturesPage";
import { GovernancePage } from "./GovernancePage";
import { GovernanceSettings } from "./GovernanceSettings";
import { EventsPage } from "./EventsPage";
import { RecordsPage, SharesPage } from "./RecordsPages";
import { LibrarySettingsPage } from "./LibrarySettingsPage";
import { MemberMemoryTab, TeamMemoryTab } from "./MemoryTab";

type TabKey = "team-memory" | "member-memory" | "resources" | "members" | "groups" | "clients" | "tokens" | "grants" | "proposals" | "experiences" | "settings" | "projects" | "terms" | "records" | "shares" | "events" | "tidy" | "conflicts" | "departures";
const TABS: TabKey[] = ["team-memory", "member-memory", "resources", "members", "groups", "clients", "tokens", "grants", "proposals", "experiences"];

export function WorkspaceDetailPage() {
  const name = useParams().name!;
  const navigate = useNavigate();
  const base = `/api/workspaces/${encodeURIComponent(name)}`;
  const detail = useAdmin<WorkspaceDetail>("workspace", base, { retry: false });
  // 当前标签和选中的成员记在地址栏里：「成员记忆」页可以把人直接带到某个团队的某个成员。
  const [params, setParams] = useSearchParams();
  const engine = useAdmin<Overview>("overview", "/api/overview", { retry: false }).data?.engine;
  const controls = engine?.libraryControls;
  const expanded = engine?.projectControls && engine.mode === "enterprise";
  const requested = params.get("tab") as TabKey | null;
  const tab: TabKey = requested === "settings" && controls ? "settings"
    : engine?.governanceControls && engine.mode === "enterprise" && (requested === "conflicts" || requested === "tidy" || requested === "departures") ? requested
    : requested === "events" && engine?.eventControls && engine.mode === "enterprise" ? "events"
    : engine?.recordControls && engine.mode === "enterprise" && (requested === "records" || requested === "shares") ? requested
    : expanded && (requested === "terms" || requested === "projects") ? requested
    : requested && TABS.includes(requested) ? requested : "team-memory";
  const person = params.get("person") ?? "";
  const setTab = (next: TabKey) => {
    const query = new URLSearchParams(params);
    query.set("tab", next);
    if (next !== "member-memory") query.delete("person");
    setParams(query, { replace: true });
  };
  const pickPerson = (next: string) => {
    const query = new URLSearchParams(params);
    if (next) query.set("person", next); else query.delete("person");
    setParams(query, { replace: true });
  };
  const [issuing, setIssuing] = useState<Client>();
  const data = detail.data;

  if (detail.error instanceof ApiError && detail.error.status === 404) {
    return <Page><div className="panel"><Result status="404" title="团队不存在" subTitle={`没有标识为 ${name} 的团队。`}
      extra={<Button type="primary" onClick={() => navigate("/workspaces")}>返回团队列表</Button>} /></div></Page>;
  }
  const now = Date.now() / 1000;
  const live = (data?.tokens ?? []).filter(token => !token.revoked_at && token.exp > now);
  const needMembers = <Empty style={{ padding: 32 }} description={<span>先添加成员，再演练团队共享和个人记忆。<a onClick={() => setTab("members")}>去添加成员</a></span>} />;

  return <Page>
    <PageHeader title={<span className="workspace-title">{data?.title ?? name}<span className="mono">{name}</span></span>}
      description="成员默认能看团队记忆和自己的个人记忆。为成员登记接入端（如 cursor、codex）后，再给接入端签发令牌。" />
    <LoadError error={detail.error} onRetry={() => void detail.refetch()} />
    <StatRow loading={!data} stats={[
      { label: "成员", value: data?.members.length ?? 0, gradient: true },
      { label: "接入端", value: data?.clients.length ?? 0 },
      { label: "有效令牌", value: live.length, hint: `共签发 ${data?.tokens.length ?? 0} 个` },
      { label: "跨人授权", value: data?.grants.length ?? 0, hint: "额外可看他人的个人记忆" },
    ]} />
    <div className="panel">
      <Tabs className="panel-tabs" activeKey={tab} onChange={key => setTab(key as TabKey)} items={[
        { key: "team-memory", label: "团队记忆", children: data?.members.length
          ? <TeamMemoryTab base={base} members={data.members} active={tab === "team-memory"} /> : needMembers },
        { key: "member-memory", label: "成员记忆", children: data?.members.length
          ? <MemberMemoryTab base={base} members={data.members} active={tab === "member-memory"} person={person} onPick={pickPerson} /> : needMembers },
        { key: "resources", label: "资料", children: <DimensionViews base={base} /> },
        { key: "members", label: `成员 ${data ? data.members.length : ""}`, children: <MembersTab governance={engine?.governanceControls} base={base} data={data} loading={detail.isLoading} /> },
        { key: "groups", label: `小组 ${data ? data.groups.length : ""}`, children: <GroupsTab base={base} data={data} loading={detail.isLoading} /> },
        { key: "clients", label: `接入端 ${data ? data.clients.length : ""}`, children: <ClientsTab base={base} data={data} loading={detail.isLoading} onIssue={setIssuing} /> },
        { key: "tokens", label: `令牌 ${data ? data.tokens.length : ""}`, children: <TokensTab base={base} data={data} loading={detail.isLoading} onGoClients={() => setTab("clients")} /> },
        { key: "grants", label: `跨人阅读 ${data ? data.grants.length : ""}`, children: <GrantsTab scoped={expanded} base={base} data={data} loading={detail.isLoading} /> },
        { key: "proposals", label: "提案与标记", children: <TeamProposalsTab base={base} active={tab === "proposals"} members={data?.members ?? []} groups={data?.groups ?? []} /> },
        { key: "experiences", label: "待评测经验", children: <ExperiencesTab base={base} active={tab === "experiences"} /> },
        ...(expanded ? [
          { key: "projects", label: "项目", children: <ProjectsPage base={base} members={data?.members ?? []} /> },
          { key: "terms", label: "术语", children: <TermsPage base={base} /> },
        ] : []),
        ...(engine?.recordControls && engine.mode === "enterprise" ? [
          { key: "records", label: "记录", children: <RecordsPage key={base} base={base} /> },
          { key: "shares", label: "共享审批", children: <SharesPage base={base} /> },
        ] : []),
        ...(engine?.governanceControls && engine.mode === "enterprise" ? [
          { key: "tidy", label: "整理建议", children: <GovernancePage key={base} base={base} /> },
          { key: "conflicts", label: "冲突", children: <Tabs key={base} items={[
            { key: "cases", label: "冲突与历史", children: <GovernancePage base={base} conflicts /> },
            { key: "config", label: "治理设置", children: <GovernanceSettings base={base} /> },
            { key: "owners", label: "项目负责人", children: <ProjectsPage base={base} members={data?.members ?? []} /> },
          ]} /> },
          { key: "departures", label: "离职处理", children: <DeparturesPage key={base} base={base} members={data?.members ?? []} /> },
        ] : []),
        ...(engine?.eventControls && engine.mode === "enterprise" ? [{ key: "events", label: "事件", children: <EventsPage key={base} base={base} /> }] : []),
        ...(controls ? [{ key: "settings", label: "库设置", children: <LibrarySettingsPage key={base} base={base} eventControls={engine?.eventControls} /> }] : []),
      ]} />
    </div>
    <IssueTokenModal workspace={name} client={issuing} onClose={() => setIssuing(undefined)} />
  </Page>;
}

interface TabProps { base: string; data?: WorkspaceDetail; loading: boolean }

/** 写操作成功或失败后各弹一句提示，并让页面上的列表重新读取。success 可以是一句话，也可以按返回值来定。 */
type Notice = string | { text: string; warning: true };
function useWrite<T, R = unknown>(fn: (value: T) => Promise<R>, success: string | ((result: R) => Notice), after?: (result: R) => void) {
  const { message } = App.useApp();
  const client = useQueryClient(), account = useSession()?.user.username;
  return useMutation({
    mutationFn: fn,
    onSuccess: result => {
      const notice = typeof success === "function" ? success(result) : success;
      if (typeof notice === "string") message.success(notice); else message.warning(notice.text);
      after?.(result); void client.invalidateQueries({ queryKey: [account] });
    },
    onError: cause => message.error(errorText(cause, "操作失败")),
  });
}

/* ---- 成员 ---- */

interface MemberValues { person: string; display_name?: string; role: Role }
interface ClientValues {
  member_id: number; name: string;
  device_type?: DeviceType | ""; device_id?: string; device_name?: string; device_platform?: string; device_layer?: DeviceLayer;
}

function MembersTab({ base, data, loading, governance }: TabProps & { governance?: boolean }) {
  const [adding, setAdding] = useState(false), [clientFor, setClientFor] = useState<Member>(), [editing, setEditing] = useState<Member>();
  const [passwordFor, setPasswordFor] = useState<Member>();
  const [role, setRole] = useState<Role>("member");
  const [form] = Form.useForm<MemberValues>();
  const [passwordForm] = Form.useForm<{ password: string; confirm: string }>();
  const setPassword = useWrite((values: { password: string; confirm: string }) => send("PUT", `${base}/members/${passwordFor?.id}/password`, { password: values.password }),
    "登录密码已设置。成员可以用团队标识、人员标识和新密码登录查看自己的记忆。", () => { setPasswordFor(undefined); passwordForm.resetFields(); });
  const add = useWrite((values: MemberValues) => send("POST", `${base}/members`, values), "成员已添加", () => { setAdding(false); form.resetFields(); });
  const changeRole = useWrite(() => send("PUT", `${base}/members/${editing?.id}`, { role }), "角色已更新。本团队及该人员的所有跨团队令牌已吊销，请按新角色重新签发。", () => setEditing(undefined));
  const remove = useWrite((member: Member) => send("DELETE", `${base}/members/${member.id}`), "成员已移出。相关授权已取消，本团队及全部跨团队令牌已吊销。请按剩余团队重签。");
  const clientsOf = (member: Member) => (data?.clients ?? []).filter(item => item.member_id === member.id);

  return <>
    <div className="panel-toolbar"><Typography.Text type="secondary">人员标识写进令牌的 sub，记忆服务按它区分个人记忆。</Typography.Text><span className="spacer" />
      <Button type="primary" icon={<Plus size={14} />} onClick={() => setAdding(true)}>添加成员</Button></div>
    <Table<Member> rowKey="id" loading={loading} dataSource={data?.members ?? []} pagination={false}
      locale={{ emptyText: <Empty description="还没有成员" /> }}
      columns={[
        { title: "成员", key: "who", render: (_, row) => <div className="cell-title"><strong>{row.display_name}</strong><span className="mono">{row.person}</span></div> },
        { title: "角色", dataIndex: "role", width: 150, render: (role: Role) => <RoleTag role={role} /> },
        { title: "接入端", key: "clients", render: (_, row) => { const list = clientsOf(row);
          return list.length ? <Space size={4} wrap>{list.map(item => <Tag key={item.id} bordered={false}><Mono>{item.name}</Mono></Tag>)}</Space> : <Typography.Text type="secondary">未登记</Typography.Text>; } },
        { title: "登录", key: "login", width: 110, render: (_, row) => row.role === "ingestor"
          ? <Typography.Text type="secondary">不登录</Typography.Text>
          : row.has_password ? <Tag color="success" bordered={false}>已设密码</Tag> : <Typography.Text type="secondary">未设密码</Typography.Text> },
        { title: "加入", dataIndex: "created_at", width: 110, render: (value: number) => <span title={formatTime(value)}>{relativeTime(value)}</span> },
        { title: "", key: "actions", width: 300, render: (_, row) => <Space size={0}>
          {row.role !== "ingestor" && <Button type="link" size="small" onClick={() => { setPasswordFor(row); passwordForm.resetFields(); }}>{row.has_password ? "改密码" : "设密码"}</Button>}
          <Button type="link" size="small" onClick={() => { setEditing(row); setRole(row.role); }}>改角色</Button>
          <Button type="link" size="small" onClick={() => setClientFor(row)}>登记接入端</Button>
          <Popconfirm title={governance ? "移出并归档该成员个人资料，同时吊销令牌、删除接入端和相关授权？" : "移出会吊销本团队及全部跨团队令牌，删除本团队接入端并取消相关授权。需要时请重新签发。"} okText="移出" okButtonProps={{ danger: true }} cancelText="取消" onConfirm={() => remove.mutate(row)}>
            <Button type="link" danger size="small">移出</Button>
          </Popconfirm>
        </Space> },
      ]} />

    <Modal title="添加成员" open={adding} onCancel={() => setAdding(false)} okText="添加" cancelText="取消" confirmLoading={add.isPending} onOk={() => form.submit()} destroyOnHidden>
      <Form form={form} layout="vertical" requiredMark={false} initialValues={{ role: "member" }} onFinish={values => add.mutate(values)}>
        <Form.Item name="person" label="人员标识" extra="同一团队内唯一，比如工号或拼音" rules={[{ required: true, whitespace: true, message: "请输入人员标识" }, { max: 80 }]}>
          <Input placeholder="zhangsan" autoFocus /></Form.Item>
        <Form.Item name="display_name" label="显示名"><Input placeholder="张三" maxLength={80} /></Form.Item>
        <Form.Item name="role" label="角色">
          <Select optionLabelProp="label" options={roleOptions.map(item => ({ value: item.value, label: item.label,
            title: item.hint }))} optionRender={option => <div className="role-option"><span>{option.label}</span>
              <small>{roleOptions.find(item => item.value === option.value)?.hint}</small></div>} />
        </Form.Item>
      </Form>
    </Modal>
    <AddClientModal base={base} members={data?.members ?? []} member={clientFor} onClose={() => setClientFor(undefined)} />
    <Modal title={editing ? `修改 ${editing.display_name} 的角色` : "修改角色"} open={!!editing} onCancel={() => setEditing(undefined)}
      okText="保存" cancelText="取消" confirmLoading={changeRole.isPending} onOk={() => changeRole.mutate(undefined)} destroyOnHidden>
      <Select value={role} onChange={setRole} style={{ width: "100%" }} options={roleOptions.map(item => ({ value: item.value, label: item.label }))} />
      <Typography.Paragraph type="secondary" style={{ margin: "12px 0 0" }}>修改角色会吊销该成员在本团队的有效令牌及全部跨团队令牌。请按新角色重新签发。</Typography.Paragraph>
    </Modal>
    <Modal title={passwordFor ? `给 ${passwordFor.display_name || passwordFor.person} 设置登录密码` : "设置登录密码"} open={!!passwordFor}
      onCancel={() => setPasswordFor(undefined)} okText="保存" cancelText="取消" confirmLoading={setPassword.isPending} onOk={() => passwordForm.submit()} destroyOnHidden>
      <Form form={passwordForm} layout="vertical" requiredMark={false} onFinish={values => setPassword.mutate(values)}>
        <Form.Item name="password" label="登录密码" extra="至少 8 位。成员在登录页选「成员登录」，填团队标识、人员标识和这个密码。"
          rules={[{ required: true, message: "请输入登录密码" }, { min: 8, message: "密码至少 8 位" }]}>
          <Input.Password autoComplete="new-password" autoFocus /></Form.Item>
        <Form.Item name="confirm" label="确认密码" dependencies={["password"]}
          rules={[{ required: true, message: "请再输入一次密码" },
            ({ getFieldValue }) => ({ validator: (_, value) => !value || value === getFieldValue("password") ? Promise.resolve() : Promise.reject(new Error("两次输入的密码不一致")) })]}>
          <Input.Password autoComplete="new-password" /></Form.Item>
      </Form>
    </Modal>
  </>;
}

function AddClientModal({ base, members, member, onClose, open }: { base: string; members: Member[]; member?: Member; onClose: () => void; open?: boolean }) {
  const [form] = Form.useForm<ClientValues>();
  const add = useWrite((values: ClientValues) => send("POST", `${base}/clients`, values), "接入端已登记", () => { form.resetFields(); onClose(); });
  return <Modal title="登记接入端" open={open ?? !!member} onCancel={onClose} okText="登记" cancelText="取消" confirmLoading={add.isPending} onOk={() => form.submit()} destroyOnHidden>
    <Form form={form} layout="vertical" requiredMark={false} initialValues={{ member_id: member?.id, device_type: "", device_layer: "member" }} onFinish={values => add.mutate(values)}>
      <Form.Item name="member_id" label="成员" rules={[{ required: true, message: "请选择成员" }]}>
        <Select placeholder="选择成员" options={members.map(item => ({ value: item.id, label: `${item.display_name}（${item.person}）` }))} />
      </Form.Item>
      <Form.Item name="name" label="接入端名称" extra="写进令牌的 client，便于区分同一个人的不同智能体或终端" rules={[{ required: true, whitespace: true, message: "请输入名称" }, { max: 80 }]}>
        <Input placeholder="xiaoai-watch / cursor" autoFocus={!!member} />
      </Form.Item>
      <Form.Item name="device_type" label="绑定设备类型（可选）" extra="填写后签出的 JWT 会锁定设备身份，防伪造；留空则由端侧通过请求头或 clientInfo 上报">
        <Select options={[{ value: "", label: "不绑定具体设备" }, ...DEVICE_TYPES.map(([value, label]) => ({ value, label }))]} />
      </Form.Item>
      <Form.Item name="device_id" label="设备 ID（可选）" extra="逻辑标识，如 watch-linlan-01；填写设备类型时留空则默认同接入端名称">
        <Input placeholder="watch-linlan-01" maxLength={80} />
      </Form.Item>
      <Form.Item name="device_name" label="设备显示名（可选）">
        <Input placeholder="林岚的小米手表 S4" maxLength={80} />
      </Form.Item>
      <Space style={{ width: "100%" }} size={12}>
        <Form.Item name="device_platform" label="系统/平台（可选）" style={{ flex: 1, marginBottom: 0 }}>
          <Input placeholder="vela / hyperos / ios / windows" maxLength={40} />
        </Form.Item>
        <Form.Item name="device_layer" label="设备可见层" extra="个人设备默认不进团队公共图谱" style={{ flex: 1, marginBottom: 0 }}>
          <Select options={[{ value: "member", label: "个人设备（保护隐私）" }, { value: "team", label: "团队共享设备（可入图谱）" }]} />
        </Form.Item>
      </Space>
    </Form>
  </Modal>;
}

/* ---- 接入端 ---- */

function ClientsTab({ base, data, loading, onIssue }: TabProps & { onIssue: (client: Client) => void }) {
  const [adding, setAdding] = useState(false);
  const remove = useWrite((client: Client) => send("DELETE", `${base}/clients/${client.id}`), "接入端已删除，未过期令牌已吊销");
  const now = Date.now() / 1000;
  const liveCount = (client: Client) => (data?.tokens ?? []).filter(token => token.client_id === client.id && !token.revoked_at && token.exp > now).length;
  return <>
    <div className="panel-toolbar"><Typography.Text type="secondary">令牌按接入端签发，角色跟随所属成员；可按设备单独登记与吊销。</Typography.Text><span className="spacer" />
      <Button icon={<Plus size={14} />} disabled={!data?.members.length} onClick={() => setAdding(true)}>登记接入端</Button></div>
    <Table<Client> rowKey="id" loading={loading} dataSource={data?.clients ?? []} pagination={false}
      locale={{ emptyText: <Empty description={data?.members.length ? "还没有接入端" : "先添加成员，再登记接入端"} /> }}
      columns={[
        { title: "接入端", dataIndex: "name", render: (value: string) => <Mono>{value}</Mono> },
        { title: "绑定设备", key: "device", render: (_, row) => (row.device_id || row.device_type || row.device_name)
          ? <Space size={4} wrap>
              <Tag color="cyan" bordered={false}>{deviceTypeLabel(row.device_type)}</Tag>
              <span>{row.device_name || row.device_id || row.name}</span>
              {row.device_layer === "team" ? <Tag color="blue" bordered={false}>共享</Tag> : null}
            </Space>
          : <Typography.Text type="secondary">未绑定</Typography.Text> },
        { title: "所属成员", key: "who", render: (_, row) => <div className="cell-title"><strong>{row.display_name}</strong><span className="mono">{row.person}</span></div> },
        { title: "角色", dataIndex: "role", width: 150, render: (role: Role) => <RoleTag role={role} /> },
        { title: "有效令牌", key: "live", width: 100, align: "right", render: (_, row) => liveCount(row) },
        { title: "", key: "actions", width: 180, render: (_, row) => <Space size={0}>
          <Button type="link" size="small" icon={<KeyRound size={13} />} onClick={() => onIssue(row)}>签发令牌</Button>
          <Popconfirm title="删除后，这个接入端未过期的令牌会吊销" okText="删除" okButtonProps={{ danger: true }} cancelText="取消" onConfirm={() => remove.mutate(row)}>
            <Button type="link" danger size="small">删除</Button>
          </Popconfirm>
        </Space> },
      ]} />
    <AddClientModal base={base} members={data?.members ?? []} open={adding} onClose={() => setAdding(false)} />
  </>;
}

/* ---- 令牌 ---- */

export function useRevoke(base: (token: IssuedToken) => string) {
  return useWrite((token: IssuedToken) => send("POST", `${base(token)}/tokens/${encodeURIComponent(token.jti)}/revoke`), "令牌已吊销");
}

function TokensTab({ base, data, loading, onGoClients }: TabProps & { onGoClients: () => void }) {
  const revoke = useRevoke(() => base);
  return <>
    <div className="panel-toolbar"><Typography.Text type="secondary">吊销会登记到记忆服务，持有这个令牌的智能体立即失去访问。</Typography.Text><span className="spacer" />
      <Button icon={<KeyRound size={14} />} onClick={onGoClients}>去签发</Button></div>
    <TokenTable rows={data?.tokens ?? []} loading={loading} onRevoke={token => revoke.mutate(token)} />
  </>;
}

export function TokenTable({ rows, loading, onRevoke, showWorkspace = false }: { rows: IssuedToken[]; loading: boolean; onRevoke: (token: IssuedToken) => void; showWorkspace?: boolean }) {
  const navigate = useNavigate();
  return <Table<IssuedToken> rowKey="jti" loading={loading} dataSource={rows} pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
    locale={{ emptyText: <Empty description="还没有签发令牌" /> }}
    columns={[
      { title: "持有人", key: "who", render: (_, row) => <div className="cell-title"><strong>{row.person}</strong><span className="mono">{row.client_name}</span></div> },
      { title: "绑定设备", key: "device", width: 170, render: (_, row) => (row.device_id || row.device_type || row.device_name)
        ? <Space size={4} wrap><Tag color="cyan" bordered={false}>{deviceTypeLabel(row.device_type)}</Tag><span>{row.device_name || row.device_id}</span></Space>
        : <Typography.Text type="secondary">—</Typography.Text> },
      ...(showWorkspace ? [{ title: "团队", dataIndex: "workspace", width: 140, render: (value: string) =>
        <a onClick={() => navigate(`/workspaces/${encodeURIComponent(value)}`)}><Mono>{value}</Mono></a> }] : []),
      { title: "角色", dataIndex: "role", width: 140, render: (role: Role) => <RoleTag role={role} /> },
      { title: "状态", key: "state", width: 130, render: (_, row) => <TokenStateTag token={row} /> },
      { title: "签发", dataIndex: "created_at", width: 110, render: (value: number) => <span title={formatTime(value)}>{relativeTime(value)}</span> },
      { title: "到期", dataIndex: "exp", width: 130, render: (value: number, row) => row.revoked_at ? <Typography.Text type="secondary">吊销于 {relativeTime(row.revoked_at)}</Typography.Text>
        : <Tooltip title={formatTime(value)}>{untilTime(value)}</Tooltip> },
      { title: "编号", dataIndex: "jti", width: 110, render: (value: string) => <Tooltip title={value}><Mono>{value.slice(0, 8)}</Mono></Tooltip> },
      { title: "", key: "actions", width: 70, render: (_, row) => ["active", "expiring"].includes(tokenState(row))
        && <Popconfirm title="吊销后，使用这个令牌的智能体会立即失去访问" okText="吊销" okButtonProps={{ danger: true }} cancelText="取消" onConfirm={() => onRevoke(row)}>
          <Button type="link" danger size="small">吊销</Button></Popconfirm> },
    ]} />;
}

/* ---- 跨人阅读 ---- */

type GrantValues = Omit<Grant, "created_at" | "expires_at"> & { deadline?: string };

export function GrantsTab({ base, data, loading, scoped }: TabProps & { scoped?: boolean }) {
  const projects = useAdmin<ProjectList>("projects", base + "/projects", { enabled: !!scoped, retry: false });
  const [form] = Form.useForm<GrantValues>();
  const grant = useWrite(({ deadline, ...values }: GrantValues) => send("POST", `${base}/grants`, { ...values, expires_at: deadline ? Math.floor(Date.parse(deadline) / 1000) : undefined }), "已授权", () => form.resetFields());
  const remove = useWrite((values: GrantValues) => send("DELETE", `${base}/grants`, values), "已取消授权");
  const names = new Map((data?.members ?? []).map(item => [item.person, item.display_name]));
  const options = (data?.members ?? []).map(item => ({ value: item.person, label: `${item.display_name}（${item.person}）` }));
  const label = (person: string) => <span>{names.get(person) ?? person} <Mono>{person}</Mono></span>;

  return <>
    <Form form={form} layout="inline" className="inline-form" onFinish={values => grant.mutate(values)}>
      <Form.Item name="reader" rules={[{ required: true, message: "选择谁可以看" }]}><Select showSearch placeholder="谁可以看" style={{ width: 200 }} options={options} /></Form.Item>
      <ArrowRight size={16} color="#94A3B8" />
      <Form.Item name="subject" dependencies={["reader"]} rules={[{ required: true, message: "选择看谁的" },
        ({ getFieldValue }) => ({ validator: (_, value) => value && value === getFieldValue("reader") ? Promise.reject(new Error("成员本来就能看自己的")) : Promise.resolve() })]}>
        <Select showSearch placeholder="看谁的个人记忆" style={{ width: 200 }} options={options} /></Form.Item>
      {scoped && <>
        <Form.Item name="projects"><Select mode="multiple" placeholder="全部项目" style={{ minWidth: 150 }}
          options={Object.entries(projects.data?.projects ?? {}).map(([value, project]) => ({ value, label: project.title || value }))} /></Form.Item>
        <Form.Item name="kinds"><Select mode="multiple" placeholder="全部类型" style={{ minWidth: 150 }}
          options={KINDS.map(([value, label]) => ({ value, label }))} /></Form.Item>
        <Form.Item name="deadline" label="截止时间" rules={[{ validator: (_, value) =>
          !value || Date.parse(value) > Date.now() ? Promise.resolve() : Promise.reject(new Error("请选未来的时间")) }]}>
          <Input type="datetime-local" /></Form.Item>
        <Form.Item name="reason"><Input placeholder="授权原因" maxLength={500} /></Form.Item>
      </>}
      <Button type="primary" htmlType="submit" loading={grant.isPending} disabled={(data?.members.length ?? 0) < 2}>授权</Button>
    </Form>
    {scoped && <>
      <LoadError error={projects.error} onRetry={() => void projects.refetch()} />
      <Typography.Paragraph type="secondary">留空表示不限制该项。再次授权会覆盖这两人之间原有的阅读范围。</Typography.Paragraph>
    </>}
    <Table<Grant> rowKey={row => `${row.reader}->${row.subject}`} loading={loading} dataSource={data?.grants ?? []} pagination={false}
      locale={{ emptyText: <Empty description="没有额外授权。成员默认能看团队记忆和自己的个人记忆。" /> }}
      columns={[
        { title: "授权", key: "flow", render: (_, row) => <span className="grant-flow">{label(row.reader)}<ArrowRight size={14} />{label(row.subject)}</span> },
        ...(scoped ? [{ title: "范围与期限", key: "scope", render: (_: unknown, row: Grant) => {
          const days = row.expires_at && Math.ceil((row.expires_at - Date.now() / 1000) / 86400);
          return <div>
            <div>{row.projects?.join("、") || "全部项目"} · {row.kinds?.map(kindLabel).join("、") || "全部类型"}</div>
            <span title={formatTime(row.expires_at)}>{days === undefined ? "长期" : days > 0 ? "剩余 " + days + " 天" : "已过期"}</span>
            {row.reason && <div>{row.reason}</div>}
          </div>;
        } }] : []),
        { title: "说明", key: "hint", render: (_, row) => <Typography.Text type="secondary">{names.get(row.reader) ?? row.reader} 可以看 {names.get(row.subject) ?? row.subject} 的个人记忆</Typography.Text> },
        { title: "时间", dataIndex: "created_at", width: 110, render: (value: number) => <span title={formatTime(value)}>{relativeTime(value)}</span> },
        { title: "", key: "actions", width: 70, render: (_, row) => <Popconfirm title="取消这条授权？" okText="取消授权" cancelText="保留"
          onConfirm={() => remove.mutate({ reader: row.reader, subject: row.subject })}><Button type="link" danger size="small">取消</Button></Popconfirm> },
      ]} />
  </>;
}

/* ---- 小组 ---- */

/** 小组把成员分组：团队记忆可以只面向某个小组（audience.groups），成员令牌里的 groups 声明来自这里。 */
function GroupsTab({ base, data, loading }: TabProps) {
  const [editing, setEditing] = useState<MemberGroup | "new">();
  const [name, setName] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const save = useWrite((values: { name: string; members: string[] }) => editing === "new"
    ? send("POST", `${base}/groups`, values) : send("PUT", `${base}/groups/${encodeURIComponent(values.name)}`, { members: values.members }),
    "小组已保存。成员重新签发的令牌会带上所在小组。", () => setEditing(undefined));
  const remove = useWrite((group: MemberGroup) => send("DELETE", `${base}/groups/${encodeURIComponent(group.name)}`), "小组已删除");
  const names = new Map((data?.members ?? []).map(member => [member.person, member.display_name || member.person]));
  const open = (group: MemberGroup | "new") => {
    setEditing(group); setName(group === "new" ? "" : group.name); setMembers(group === "new" ? [] : group.members);
  };
  return <>
    <div className="panel-toolbar"><Typography.Text type="secondary">小组用来圈定受众：团队记忆审核时可以只给某些小组看。成员移出团队时会自动离开所有小组。</Typography.Text><span className="spacer" />
      <Button type="primary" icon={<Plus size={14} />} onClick={() => open("new")}>新建小组</Button></div>
    <Table<MemberGroup> rowKey="name" loading={loading} dataSource={data?.groups ?? []} pagination={false}
      locale={{ emptyText: <Empty description="还没有小组" /> }}
      columns={[
        { title: "小组", dataIndex: "name", width: 200, render: (value: string) => <strong>{value}</strong> },
        { title: "成员", key: "members", render: (_, row) => row.members.length
          ? <Space size={4} wrap>{row.members.map(person => <Tag key={person} bordered={false}>{names.get(person) ?? person}<span className="mono" style={{ marginLeft: 4 }}>{person}</span></Tag>)}</Space>
          : <Typography.Text type="secondary">没有成员</Typography.Text> },
        { title: "", key: "actions", width: 130, render: (_, row) => <Space size={0}>
          <Button type="link" size="small" onClick={() => open(row)}>编辑</Button>
          <Popconfirm title="删除这个小组？已经按这个小组限定受众的团队记忆会改为无人可见，需要重新审核设置受众" okText="删除" okButtonProps={{ danger: true }} cancelText="取消" onConfirm={() => remove.mutate(row)}>
            <Button type="link" danger size="small">删除</Button></Popconfirm>
        </Space> },
      ]} />
    <Modal title={editing === "new" ? "新建小组" : `编辑小组 ${editing ?? ""}`} open={!!editing} onCancel={() => setEditing(undefined)} okText="保存" cancelText="取消"
      confirmLoading={save.isPending} okButtonProps={{ disabled: !name.trim() }} onOk={() => save.mutate({ name: name.trim(), members })} destroyOnHidden>
      <Form layout="vertical" requiredMark={false}>
        <Form.Item label="小组名" extra="写进令牌的 groups 声明，也是团队记忆 audience.groups 里用的名字">
          <Input value={name} onChange={event => setName(event.target.value)} placeholder="cs" disabled={editing !== "new"} maxLength={80} autoFocus /></Form.Item>
        <Form.Item label="成员">
          <Select mode="multiple" value={members} onChange={setMembers} placeholder="选择小组成员" optionFilterProp="label"
            options={(data?.members ?? []).map(member => ({ value: member.person, label: `${member.display_name || member.person}（${member.person}）` }))} />
        </Form.Item>
      </Form>
    </Modal>
  </>;
}

/* ---- 团队提案与标记 ---- */

const PROPOSAL_STATES = [
  { value: "pending", label: "待审提案" }, { value: "flagged", label: "成员标记" },
  { value: "approved", label: "已通过" }, { value: "rejected", label: "已驳回" }, { value: "all", label: "全部" },
];
const REVIEW_TAGS: Record<string, { label: string; color: string }> = {
  pending: { label: "待审核", color: "warning" }, approved: { label: "已通过", color: "success" }, rejected: { label: "已驳回", color: "error" },
};

/** 团队记忆候选（admin 的 memory_rollup 汇总出来）和成员对团队记忆的质疑标记，由平台管理员通过、驳回或裁决。 */
type AudienceMode = "team" | "persons" | "groups";

function audienceText(audience?: Audience | null) {
  if (!audience || (!audience.persons.length && !audience.groups.length)) return "";
  const parts = [];
  if (audience.persons.length) parts.push(`成员 ${audience.persons.join("、")}`);
  if (audience.groups.length) parts.push(`小组 ${audience.groups.join("、")}`);
  return parts.join("；");
}

function TeamProposalsTab({ base, active, members, groups }: { base: string; active: boolean; members: Member[]; groups: MemberGroup[] }) {
  const [state, setState] = useState("pending");
  const [approving, setApproving] = useState<TeamProposal>();
  const [rejecting, setRejecting] = useState<TeamProposal>();
  const [supersedes, setSupersedes] = useState("");
  const [content, setContent] = useState("");
  const [validFrom, setValidFrom] = useState("");
  const [validTo, setValidTo] = useState("");
  const [reason, setReason] = useState("");
  const [audienceMode, setAudienceMode] = useState<AudienceMode>("team");
  const [audiencePersons, setAudiencePersons] = useState<string[]>([]);
  const [audienceGroups, setAudienceGroups] = useState<string[]>([]);
  const [merging, setMerging] = useState<{ proposal: TeamProposal; perspective: Perspective }>();
  const [mergeContent, setMergeContent] = useState("");
  const list = useAdmin<TeamProposalsView>("team-proposals", `${base}/team-proposals?state=${state}`, { enabled: active, retry: false });
  const items = list.data?.items ?? [];
  const approve = useWrite((proposal: TeamProposal) => send<{ superseded?: string; audience?: Audience }>("POST", `${base}/team-proposals/${encodeURIComponent(proposal.id)}/approve`,
    { supersedes: supersedes.trim(), validFrom: validFrom.trim(), validTo: validTo.trim(),
      content: content.trim() && content.trim() !== proposal.content.trim() ? content : undefined,
      audience: audienceMode === "team" ? undefined : { persons: audienceMode === "persons" ? audiencePersons : [], groups: audienceMode === "groups" ? audienceGroups : [] } }),
    result => {
      const scope = audienceText(result?.audience);
      const base = result?.superseded ? `已通过，并替换了旧记忆 ${result.superseded}` : "已通过，这条候选进入团队层";
      return `${base}${scope ? `，只面向${scope}` : "，全员可召回"}`;
    }, () => setApproving(undefined));
  const reject = useWrite((proposal: TeamProposal) => send("POST", `${base}/team-proposals/${encodeURIComponent(proposal.id)}/reject`, { reason: reason.trim() }),
    "已驳回，这条候选不再进入召回", () => setRejecting(undefined));
  const resolve = useWrite((input: { id: string; action: "keep" | "archive" }) =>
    send<{ resolution: string }>("POST", `${base}/team-proposals/${encodeURIComponent(input.id)}/resolve-flag`, { action: input.action }),
    result => result?.resolution === "archive" ? "已归档这条团队记忆" : "已保留这条团队记忆，清掉了标记");
  const view = useWrite((input: { id: string; perspectiveId: string; action: "merge" | "dismiss"; content?: string }) =>
    send<{ status: string; contentUpdated?: boolean }>("POST", `${base}/team-proposals/${encodeURIComponent(input.id)}/resolve-perspective`, input),
    result => result?.status === "merged"
      ? (result.contentUpdated ? "已合并进正文，这条记忆按新的理解展示" : "已标记为合并，正文未改")
      : "已忽略这个视角，正文不变", () => setMerging(undefined));
  const openApprove = (proposal: TeamProposal) => {
    setApproving(proposal); setSupersedes(proposal.suggestedSupersedes || proposal.conflicts[0] || ""); setValidFrom(""); setValidTo("");
    setContent(proposal.content);
    // 只有一个人的依据时，默认不放进全团队：先限定给依据里的人，管理员可以改成全团队或小组。
    const source = proposal.people.filter(person => members.some(member => member.person === person));
    if (proposal.singleSource && source.length) { setAudienceMode("persons"); setAudiencePersons(source); } else { setAudienceMode("team"); setAudiencePersons([]); }
    setAudienceGroups([]);
  };
  const openReject = (proposal: TeamProposal) => { setRejecting(proposal); setReason(""); };
  const openMerge = (proposal: TeamProposal, perspective: Perspective) => {
    setMerging({ proposal, perspective }); setMergeContent(`${proposal.content}\n（${perspective.person} 的视角：${perspective.content}）`);
  };
  const choices = approving ? [...new Set([approving.suggestedSupersedes, ...approving.conflicts].filter(Boolean))] : [];

  return <>
    <div className="panel-toolbar">
      <Select size="small" value={state} onChange={setState} style={{ width: 120 }} options={PROPOSAL_STATES} />
      <Typography.Text type="secondary">成员汇总出的团队记忆候选要在这里通过后才全员可见；成员标记的团队记忆要在这里裁决保留或归档。</Typography.Text>
      <span className="spacer" />
      <Button icon={<RefreshCw size={14} />} loading={list.isFetching} onClick={() => void list.refetch()}>刷新</Button>
    </div>
    {list.error && <div style={{ padding: "12px 16px 0" }}><Alert type="error" showIcon message={errorText(list.error, "读取失败")} /></div>}
    <Table<TeamProposal> rowKey="id" loading={list.isLoading} dataSource={items} pagination={{ pageSize: 20, hideOnSinglePage: true }}
      locale={{ emptyText: <Empty description={state === "pending" ? "没有待审的团队提案" : state === "flagged" ? "没有成员标记的团队记忆" : "没有符合条件的条目"} /> }}
      columns={[
        { title: "记忆", key: "content", render: (_, row) => <div className="cell-title">
          <Space size={6}><KindTag kind={row.kind} />
            {row.reviewStatus && REVIEW_TAGS[row.reviewStatus] ? <Tag color={REVIEW_TAGS[row.reviewStatus].color} bordered={false}>{REVIEW_TAGS[row.reviewStatus].label}</Tag> : null}
            {row.flags.length ? <Tag color="error" bordered={false}>被标记 {row.flags.length} 次</Tag> : null}
            {row.reviewStatus === "pending" && row.singleSource ? <Tooltip title="依据里只有一个人：直接放进全团队容易变成个人结论，建议限定受众或等更多人确认"><Tag color="orange" bordered={false}>单一来源</Tag></Tooltip> : null}
            {audienceText(row.audience) ? <Tag color="blue" bordered={false}>仅限 {audienceText(row.audience)}</Tag> : null}
            {(row.confirmCount ?? 0) > 0 ? <Tooltip title={(row.confirmations ?? []).map(item => item.person).join("、")}><Tag color="green" bordered={false}>{row.confirmCount} 人确认</Tag></Tooltip> : null}
            <Mono>{row.id}</Mono></Space>
          <span title={row.content} style={{ display: "block", marginTop: 4 }}>{row.content.length > 240 ? `${row.content.slice(0, 240)}…` : row.content}</span>
          {row.conflicts.length ? <span style={{ color: "var(--warning, #D48806)" }}>与已有团队记忆冲突：{row.conflicts.join("、")}</span> : null}
          {(row.perspectives ?? []).filter(item => (item.status || "open") === "open").map(item => <div key={item.id} style={{ marginTop: 6, padding: "6px 10px", borderRadius: 6, background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
            <strong>{item.person}</strong> 的视角：{item.content}
            <Space size={0} style={{ marginLeft: 8 }}>
              <Button type="link" size="small" style={{ padding: "0 4px", height: "auto" }} onClick={() => openMerge(row, item)}>合并进正文</Button>
              <Popconfirm title="忽略这个视角？正文不变，召回里不再显示" okText="忽略" cancelText="取消"
                onConfirm={() => view.mutate({ id: row.id, perspectiveId: item.id, action: "dismiss" })}>
                <Button type="link" size="small" danger style={{ padding: "0 4px", height: "auto" }}>忽略</Button></Popconfirm>
            </Space>
          </div>)}
          {row.rejectedReason ? <span>驳回原因：{row.rejectedReason}</span> : null}
        </div> },
        { title: "来自", key: "who", width: 150, render: (_, row) => <div className="cell-title"><span className="mono">{row.submittedBy || row.person || "—"}</span>
          {row.people.length ? <span title={row.people.join("、")}>{row.people.slice(0, 3).join("、")}{row.people.length > 3 ? ` 等 ${row.people.length} 人` : ""}</span> : null}</div> },
        { title: "时间", dataIndex: "createdAt", width: 110, render: (value: number) => <span title={formatTime(value)}>{relativeTime(value)}</span> },
        { title: "", key: "actions", width: 200, render: (_, row) => row.flags.length ? <Space size={0}>
          <Popconfirm title="保留这条记忆并清掉成员标记？" okText="保留" cancelText="取消" onConfirm={() => resolve.mutate({ id: row.id, action: "keep" })}>
            <Button type="link" size="small">保留</Button></Popconfirm>
          <Popconfirm title="归档后召回不再返回这条记忆，之后可以在团队记忆里恢复" okText="归档" okButtonProps={{ danger: true }} cancelText="取消"
            onConfirm={() => resolve.mutate({ id: row.id, action: "archive" })}>
            <Button type="link" danger size="small">归档</Button></Popconfirm>
        </Space> : row.reviewStatus === "pending" ? <Space size={0}>
          <Button type="link" size="small" onClick={() => openApprove(row)}>通过</Button>
          <Button type="link" size="small" danger onClick={() => openReject(row)}>驳回</Button>
        </Space> : null },
      ]} />

    <Modal title="通过团队提案" open={!!approving} onCancel={() => setApproving(undefined)} okText="通过" cancelText="取消"
      confirmLoading={approve.isPending} onOk={() => approving && approve.mutate(approving)} destroyOnHidden>
      {approving && <>
        <Form layout="vertical" requiredMark={false}>
          <Form.Item label="正文" extra="可以直接修改后再通过；通过后用的是改过的正文">
            <Input.TextArea autoSize={{ minRows: 3, maxRows: 10 }} value={content} onChange={event => setContent(event.target.value)} />
          </Form.Item>
        </Form>
        {approving.conflicts.length > 0 && <Alert type="warning" showIcon style={{ marginBottom: 12 }}
          message={`这条候选与已有团队记忆冲突（${approving.conflicts.join("、")}），必须选一条旧记忆替换后才能通过。`} />}
        {approving.singleSource && <Alert type="warning" showIcon style={{ marginBottom: 12 }}
          message="这条候选的依据只有一个人。面向全团队前，先确认它是不是个人结论；只适用于某些人或小组的话，在下面限定受众。" />}
        <Form layout="vertical" requiredMark={false}>
          <Form.Item label="谁可以看到" extra="面向全团队时所有人可召回；限定后只有名单里的成员（令牌里的小组来自「小组」页）能看到">
            <Space direction="vertical" style={{ width: "100%" }} size={8}>
              <Select value={audienceMode} onChange={value => setAudienceMode(value)} style={{ width: 220 }} options={[
                { value: "team", label: "全团队" }, { value: "persons", label: "指定成员" }, { value: "groups", label: "指定小组" },
              ]} />
              {audienceMode === "persons" && <Select mode="multiple" value={audiencePersons} onChange={setAudiencePersons} placeholder="选择能看到的成员" optionFilterProp="label"
                options={members.map(member => ({ value: member.person, label: `${member.display_name || member.person}（${member.person}）` }))} />}
              {audienceMode === "groups" && (groups.length
                ? <Select mode="multiple" value={audienceGroups} onChange={setAudienceGroups} placeholder="选择能看到的小组"
                    options={groups.map(group => ({ value: group.name, label: `${group.name}（${group.members.length} 人）` }))} />
                : <Typography.Text type="secondary">还没有小组，先到「小组」页创建。</Typography.Text>)}
            </Space>
          </Form.Item>
          <Form.Item label="替换哪条旧团队记忆" extra="选中的旧记忆会归档；不冲突时可以不选">
            <Select allowClear value={supersedes || undefined} onChange={value => setSupersedes(value ?? "")} placeholder="不替换"
              options={choices.map(id => ({ value: id, label: id }))} />
          </Form.Item>
          <Space wrap>
            <Form.Item label="生效起（可选）"><Input value={validFrom} onChange={event => setValidFrom(event.target.value)} placeholder="ISO 时间，留空为现在" style={{ width: 220 }} /></Form.Item>
            <Form.Item label="生效止（可选）"><Input value={validTo} onChange={event => setValidTo(event.target.value)} placeholder="留空为长期有效" style={{ width: 220 }} /></Form.Item>
          </Space>
        </Form>
      </>}
    </Modal>
    <Modal title="驳回团队提案" open={!!rejecting} onCancel={() => setRejecting(undefined)} okText="驳回" okButtonProps={{ danger: true }} cancelText="取消"
      confirmLoading={reject.isPending} onOk={() => rejecting && reject.mutate(rejecting)} destroyOnHidden>
      {rejecting && <>
        <Typography.Paragraph style={{ whiteSpace: "pre-wrap" }}>{rejecting.content}</Typography.Paragraph>
        <Input.TextArea value={reason} onChange={event => setReason(event.target.value)} rows={3} placeholder="驳回原因（可选）" maxLength={500} />
      </>}
    </Modal>
    <Modal title="合并视角进正文" open={!!merging} onCancel={() => setMerging(undefined)} okText="合并" cancelText="取消"
      confirmLoading={view.isPending} okButtonProps={{ disabled: !mergeContent.trim() }}
      onOk={() => merging && view.mutate({ id: merging.proposal.id, perspectiveId: merging.perspective.id, action: "merge", content: mergeContent.trim() })}
      destroyOnHidden>
      {merging && <>
        <Typography.Paragraph type="secondary">{merging.perspective.person} 对这条团队记忆的理解：{merging.perspective.content}</Typography.Paragraph>
        <Form layout="vertical" requiredMark={false}>
          <Form.Item label="合并后的正文" extra="改好后的文字会成为这条团队记忆的新正文；这个视角之后不再单独显示">
            <Input.TextArea value={mergeContent} onChange={event => setMergeContent(event.target.value)} rows={4} maxLength={4000} />
          </Form.Item>
        </Form>
      </>}
    </Modal>
  </>;
}

/* ---- 待评测经验 ---- */

const statusTags: Record<string, { label: string; color: string }> = {
  pending: { label: "待评测", color: "warning" }, approved: { label: "已通过", color: "success" }, rejected: { label: "已驳回", color: "error" },
};

export function ExperiencesTab({ base, active }: { base: string; active: boolean }) {
  const personal = base === "/api/personal";
  const [openId, setOpenId] = useState<string>();
  const experiences = useAdmin<{ items: Experience[] }>("experiences", `${base}/experiences`, { enabled: active, retry: false });
  return <>
    <div className="panel-toolbar"><Typography.Text type="secondary">先打开全文。通过后成为{personal ? "本库记忆" : "团队记忆"}，默认同时写进技能库。驳回后归档，待评测列表里不再显示。</Typography.Text><span className="spacer" />
      <Button icon={<RefreshCw size={14} />} loading={experiences.isFetching} onClick={() => void experiences.refetch()}>刷新</Button></div>
    {experiences.error && <div style={{ padding: "12px 16px 0" }}><Alert type="error" showIcon message={errorText(experiences.error, "读取失败")} /></div>}
    <Table<Experience> rowKey="id" loading={experiences.isLoading} dataSource={experiences.data?.items ?? []} pagination={{ pageSize: 20, hideOnSinglePage: true }}
      locale={{ emptyText: <Empty description="没有待评测经验" /> }}
      columns={[
        { title: "经验", key: "name", render: (_, row) => <div className="cell-title"><strong>{row.name || row.id}</strong><span title={row.excerpt}>{row.excerpt}</span></div> },
        { title: "评分", dataIndex: "qualityScore", width: 84, render: (value?: number | null) => value ?? "—" },
        { title: "来自", dataIndex: "person", width: 140, render: (value?: string) => value ? <Mono>{value}</Mono> : "—" },
        { title: "状态", dataIndex: "status", width: 110, render: (value?: string) => { const tag = statusTags[value ?? ""];
          return <Tag color={tag?.color ?? "default"} bordered={false}>{tag?.label ?? value ?? "—"}</Tag>; } },
        { title: "", key: "actions", width: 100, render: (_, row) => <Button type="link" size="small" onClick={() => setOpenId(row.id)}>查看全文</Button> },
      ]} />
    <ExperienceDrawer base={base} itemId={openId} onClose={() => setOpenId(undefined)} />
  </>;
}

/** 通过一条经验后告诉操作员什么。记忆服务的版本较旧时回答里没有 skill，就只说通过了。 */
export function approveNotice(result: ApproveResult | undefined, personal = false): Notice {
  const message = personal ? "已通过，这条经验已存入当前记忆库" : "已通过，这条经验成为团队记忆";
  const skill = result?.skill;
  if (!skill || skill.skipped) return message;
  if (skill.published) return `${message}，并发布为技能 ${skill.name}`;
  const reason = skill.reason || "记忆服务没有说明原因";
  return { text: personal ? `${message}。技能发布失败，原因是${reason}` : `${message}；技能没有写成：${reason}`, warning: true };
}

export function ExperienceDrawer({ base, itemId, onClose }: { base: string; itemId?: string; onClose: () => void }) {
  const controls = useAdmin<Overview>("overview", "/api/overview", { enabled: !!itemId, retry: false }).data?.engine?.libraryControls;
  const detail = useAdmin<Experience>("experience", `${base}/experiences/${encodeURIComponent(itemId ?? "")}`, { enabled: !!itemId, retry: false });
  const [content, setContent] = useState(""), [name, setName] = useState(""), [description, setDescription] = useState("");
  const personal = base === "/api/personal";
  const skills = personal ? "当前技能库" : "团队技能库";
  const destination = personal ? "存入当前记忆库" : "成为团队记忆";
  // 默认通过的同时写进技能库，每打开一条都从默认开始。
  const [publishSkill, setPublishSkill] = useState(true);
  useEffect(() => {
    if (!detail.data) return;
    setContent(detail.data.content ?? "");
    setName(detail.data.name ?? "");
    setDescription(detail.data.description ?? "");
    setPublishSkill(true);
  }, [detail.data, itemId]);
  const pending = (detail.data?.status ?? "pending") === "pending";
  const save = useWrite(
    () => send("PUT", `${base}/experiences/${encodeURIComponent(itemId ?? "")}`, { content, name, description }),
    "经验已保存",
  );
  const approve = useWrite(
    () => send<ApproveResult>("POST", `${base}/experiences/${encodeURIComponent(itemId ?? "")}/approve`, { publishSkill }),
    result => approveNotice(result, personal),
    onClose,
  );
  const rollback = useWrite(
    () => send<{ version: string }>("POST", `${base}/experiences/${encodeURIComponent(itemId ?? "")}/rollback`),
    result => `已恢复版本 ${result.version}`,
    onClose,
  );
  const reject = useWrite(
    () => send("POST", `${base}/experiences/${encodeURIComponent(itemId ?? "")}/reject`),
    "已驳回并归档，待评测列表里不再显示",
    onClose,
  );
  const item = detail.data;
  const tag = statusTags[item?.status ?? ""];
  return <Drawer title={item?.name || "经验全文"} open={!!itemId} onClose={onClose} width={680} destroyOnClose
    extra={item && <Space>
      {controls && item.canRollback && <Popconfirm title="恢复上一版和当时的技能发布状态？当前版本将归档。"
        okText="回滚" cancelText="取消" onConfirm={() => rollback.mutate(undefined)}>
        <Button loading={rollback.isPending}>回滚上一版</Button>
      </Popconfirm>}
      {pending && <Button disabled={!content.trim()} loading={save.isPending} onClick={() => save.mutate(undefined)}>保存</Button>}
      {pending && <Popconfirm title="驳回后这条经验会归档，待评测列表里不再显示" okText="驳回" okButtonProps={{ danger: true }} cancelText="取消" onConfirm={() => reject.mutate(undefined)}>
        <Button danger loading={reject.isPending}>驳回</Button>
      </Popconfirm>}
      {item.status !== "approved" && <Popconfirm
        title={`通过后，这条经验会${destination}${publishSkill ? "，并写进" + skills : ""}`}
        okText="通过" cancelText="取消" onConfirm={() => approve.mutate(undefined)}>
        <Button type="primary" loading={approve.isPending}>通过</Button>
      </Popconfirm>}
    </Space>}>
    {detail.error ? <Alert type="error" showIcon message={errorText(detail.error, "读取失败")} /> : item && <>
      <Space wrap style={{ marginBottom: 12 }}>
        {item.person && <Mono>{item.person}</Mono>}
        <Tag color={tag?.color ?? "default"} bordered={false}>{tag?.label ?? item.status ?? "—"}</Tag>
        {item.skillName && <Tag color="purple" bordered={false}>技能 <Mono>{item.skillName}</Mono></Tag>}
      </Space>
      {!!item.termIssues?.length && <Alert type="warning" showIcon message="请核对以下术语"
        description={item.termIssues.map(({ term, found }) => <div key={term + found}>建议用“{term}”替换“{found}”</div>)} />}
      {!!item.unverified?.length && <Alert type="warning" showIcon message="以下命令未在工具记录中核实"
        description={item.unverified.map(command => <div key={command}><Mono>{command}</Mono></div>)} />}
      {controls && <div style={{ marginBottom: 16 }}>
        <Space wrap>
          {item.version && <Tag>版本 {item.version}</Tag>}
          {item.draft && <Tag color="warning">草稿</Tag>}
          <strong>评分 {item.qualityScore == null ? "—" : `${item.qualityScore} / 10`}</strong>
        </Space>
        {item.changeSummary && <p>{item.changeSummary}</p>}
        {item.qualityScore != null && <div style={{ marginTop: 8 }}>
          {Object.entries({ triggers: "触发条件", steps: "步骤", pitfalls: "踩坑依据", reusable: "复用性", safe: "安全性" })
            .map(([key, label]) => <Tag key={key}>{label} {item.qualityDetail?.[key] ?? "—"} / 2</Tag>)}
          {item.qualityNotes && <p>{item.qualityNotes}</p>}
        </div>}
      </div>}
      {(item.supersedes || item.replacedBy) && <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
        {item.supersedes && <>这一版替换了旧版 <Mono>{item.supersedes}</Mono>。</>}
        {item.replacedBy && <>作者后来又修订过，这一版已被 <Mono>{item.replacedBy}</Mono> 替换。</>}
      </Typography.Paragraph>}
      {pending ? <>
        <Checkbox checked={publishSkill} onChange={event => setPublishSkill(event.target.checked)} style={{ marginBottom: 8 }}>
          同时写入{skills}
        </Checkbox>
        <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
          勾选后会将经验发布为技能。通过 skill_search 可以搜索。技能名取自经验名，重名时加后缀。
        </Typography.Paragraph>
        <Input value={name} onChange={event => setName(event.target.value)} placeholder="名称" style={{ marginBottom: 8 }} maxLength={120} />
        <Input value={description} onChange={event => setDescription(event.target.value)} placeholder="简介" style={{ marginBottom: 8 }} maxLength={300} />
        <Input.TextArea value={content} onChange={event => setContent(event.target.value)} rows={16} className="full-text" />
      </> : <Typography.Paragraph className="full-text" style={{ whiteSpace: "pre-wrap" }}>{item.content}</Typography.Paragraph>}
      {!!item.scripts?.length && <Typography.Paragraph type="secondary">附带脚本 {item.scripts.length} 个</Typography.Paragraph>}
      {!!item.references?.length && <Typography.Paragraph type="secondary">引用 {item.references.length} 条</Typography.Paragraph>}
    </>}
  </Drawer>;
}
