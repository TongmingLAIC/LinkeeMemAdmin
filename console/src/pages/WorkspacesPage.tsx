import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Empty, Form, Input, Modal, Table } from "antd";
import { Plus } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { send } from "../api/client";
import type { LibrariesView, WorkspaceSummary } from "../api/types";
import { errorText, formatTime, LoadError, Page, PageHeader, relativeTime, useAdmin, useSession } from "../components/common";

interface CreateValues { name: string; title?: string }

export function WorkspacesPage() {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const client = useQueryClient(), account = useSession()?.user.username;
  const workspaces = useAdmin<{ items: WorkspaceSummary[] }>("workspaces", "/api/workspaces");
  // 记忆服务上已经有、平台还没登记成团队的库。读不到（版本较旧或没连上）就不提示。
  const libraries = useAdmin<LibrariesView>("libraries", "/api/libraries", { retry: false });
  const unregistered = libraries.data?.unregistered ?? [];
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(params.get("create") === "1");
  const [form] = Form.useForm<CreateValues>();

  const create = useMutation({
    mutationFn: (values: CreateValues) => send<WorkspaceSummary>("POST", "/api/workspaces", values),
    onSuccess: created => {
      setCreating(false); form.resetFields(); message.success("团队已创建");
      void client.invalidateQueries({ queryKey: [account] });
      navigate(`/workspaces/${encodeURIComponent(created.name)}`);
    },
    onError: cause => message.error(errorText(cause, "创建失败")),
  });
  const close = () => { setCreating(false); if (params.has("create")) setParams({}); };

  const all = workspaces.data?.items ?? [];
  const needle = search.trim().toLowerCase();
  const rows = all.filter(item => !needle || item.name.toLowerCase().includes(needle) || item.title.toLowerCase().includes(needle));

  return <Page>
    <PageHeader title="团队" description="团队标识就是记忆服务里的库名，创建后不能修改。成员默认能看团队记忆和自己的个人记忆。"
      extra={<Button type="primary" className="gradient-button" icon={<Plus size={15} />} onClick={() => setCreating(true)}>新建团队</Button>} />
    <LoadError error={workspaces.error} onRetry={() => void workspaces.refetch()} />
    {unregistered.length > 0 && <Alert type="info" showIcon style={{ marginBottom: 12 }}
      message={`记忆服务上还有 ${unregistered.length} 个未登记的库`}
      description={<span>这些库在记忆服务里已经存在，但平台还没有把它们登记成团队，所以成员、令牌和权限管不到：{unregistered.map(name => <code key={name} className="mono" style={{ marginRight: 8 }}>{name}</code>)}。需要的话用「新建团队」填同样的标识来接管。</span>} />}
    <div className="panel">
      <div className="panel-toolbar">
        <Input.Search allowClear placeholder="搜索团队名称或标识" style={{ width: 260 }} onChange={event => setSearch(event.target.value)} />
      </div>
      <Table<WorkspaceSummary> rowKey="name" loading={workspaces.isLoading} dataSource={rows}
        pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
        rowClassName="clickable-row" onRow={row => ({ onClick: () => navigate(`/workspaces/${encodeURIComponent(row.name)}`) })}
        locale={{ emptyText: <Empty description={all.length ? "没有符合条件的团队" : "还没有团队"} /> }}
        columns={[
          { title: "团队", key: "name", render: (_, row) => <div className="cell-title"><strong>{row.title}</strong><span className="mono">{row.name}</span></div> },
          { title: "成员", dataIndex: "members", width: 90, align: "right" },
          { title: "接入端", dataIndex: "clients", width: 90, align: "right" },
          { title: "有效令牌", dataIndex: "activeTokens", width: 100, align: "right" },
          { title: "跨人授权", dataIndex: "grants", width: 100, align: "right" },
          { title: "创建", dataIndex: "created_at", width: 120, render: (value: number) => <span title={formatTime(value)}>{relativeTime(value)}</span> },
        ]} />
    </div>

    <Modal title="新建团队" open={creating} onCancel={close} okText="创建" cancelText="取消" confirmLoading={create.isPending}
      onOk={() => form.submit()} destroyOnHidden>
      <Form form={form} layout="vertical" requiredMark={false} onFinish={values => create.mutate(values)}>
        <Form.Item name="name" label="团队标识" extra="记忆服务里的库名，只能用字母、数字、点、下划线或减号"
          rules={[{ required: true, whitespace: true, message: "请输入团队标识" }, { pattern: /^[A-Za-z0-9_.-]+$/, message: "只能用字母、数字、点、下划线或减号" },
            { validator: (_, value?: string) => value === "." || value === ".." ? Promise.reject(new Error("不能只用点")) : Promise.resolve() }]}>
          <Input placeholder="alpha" autoFocus />
        </Form.Item>
        <Form.Item name="title" label="显示名" extra="不填时与团队标识相同"><Input placeholder="产品组" maxLength={80} /></Form.Item>
      </Form>
    </Modal>
  </Page>;
}
