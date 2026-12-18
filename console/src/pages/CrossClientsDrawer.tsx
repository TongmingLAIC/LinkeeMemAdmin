import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Drawer, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Table, Typography } from "antd";
import { send } from "../api/client";
import { DEVICE_TYPES, type Created, type CrossClient, type IssuedToken, type PersonDetails } from "../api/types";
import { CreatedTokenModal } from "../components/TokenModals";
import { errorText, formatTime, LoadError, RoleTag, TokenStateTag, useAdmin, useSession } from "../components/common";

interface IssueForm {
  name: string; workspaces: string[]; workspace: string; hours: number;
  device_id?: string; device_type?: string; device_name?: string; device_platform?: string;
}

export function CrossClientsDrawer({ person, onClose }: { person: string; onClose: () => void }) {
  const { message } = App.useApp();
  const query = useQueryClient(), account = useSession()?.user.username;
  const path = "/api/people/" + encodeURIComponent(person);
  const details = useAdmin<PersonDetails>("person", path, { retry: false });
  const members = details.data?.memberships ?? [];
  const options = members.map(item => ({ value: item.workspace, label: item.title + "（" + item.workspace + "）" }));
  const [created, setCreated] = useState<Created>();
  const [modal, setModal] = useState<{ client?: CrossClient }>();
  const [form] = Form.useForm<IssueForm>();
  const selected = Form.useWatch("workspaces", form) ?? [];
  const refresh = () => void query.invalidateQueries({ queryKey: [account] });
  const issue = useMutation({
    gcTime: 0,
    mutationFn: (data: IssueForm) => send<Created>("POST", path + "/cross-clients", modal?.client
      ? { client_id: modal.client.id, workspace: data.workspace, hours: data.hours } : data),
    onSuccess: result => { setModal(undefined); setCreated(result); refresh(); },
    onError: cause => message.error(errorText(cause, "签发失败")),
  });
  const remove = useMutation({
    mutationFn: (item: CrossClient | IssuedToken) => "jti" in item
      ? send("POST", "/api/workspaces/" + encodeURIComponent(item.workspace) + "/tokens/" + item.jti + "/revoke")
      : send("DELETE", path + "/cross-clients/" + item.id),
    onSuccess: () => { message.success("已更新跨团队接入"); refresh(); },
    onError: cause => message.error(errorText(cause, "操作失败")),
  });
  return <Drawer title={(details.data?.display_name ?? person) + " 的团队与令牌"} open onClose={onClose} width={760}
    closable={!issue.isPending} maskClosable={!issue.isPending}>
    <LoadError error={details.error} onRetry={() => void details.refetch()} />
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Alert type="info" showIcon message="各团队采用当前成员角色。移出任一团队或修改角色，所有跨团队令牌都会吊销，需重新签发。" />
      <Table rowKey="workspace" dataSource={members} loading={details.isFetching} pagination={false} size="small" columns={[
        { title: "团队", dataIndex: "title" }, { title: "标识", dataIndex: "workspace" },
        { title: "角色", render: (_, team) => <RoleTag role={team.role} /> },
      ]} />
      <Space>
        <Button type="primary" disabled={members.length < 2} onClick={() => setModal({})}>签发跨团队令牌</Button>
        {members.length < 2 && <Typography.Text type="secondary">加入两个团队后可以签发</Typography.Text>}
      </Space>
      <Table<CrossClient> rowKey="id" dataSource={details.data?.clients} pagination={false} size="small" columns={[
        { title: "接入端", dataIndex: "name" }, { title: "设备", render: (_, row) => row.device_name || row.device_id || "—" },
        { title: "团队范围", render: (_, row) => row.workspaces.join("、") },
        { title: "操作", render: (_, row) => <Space>
          {row.workspaces.every(ws => options.some(option => option.value === ws))
            ? <Button type="link" size="small" onClick={() => setModal({ client: row })}>重签</Button>
            : <Typography.Text type="warning">请重新选择团队</Typography.Text>}
          <Popconfirm title="删除此接入端并吊销其全部令牌？" okText="删除" cancelText="取消" onConfirm={() => remove.mutate(row)}>
            <Button type="link" size="small" danger>删除</Button>
          </Popconfirm>
        </Space> },
      ]} />
      <Table<IssuedToken> rowKey="jti" dataSource={details.data?.tokens} size="small"
        pagination={{ pageSize: 8, hideOnSinglePage: true }} columns={[
          { title: "接入端", dataIndex: "client_name" }, { title: "默认团队", dataIndex: "workspace" },
          { title: "到期时间", render: (_, row) => formatTime(row.exp) },
          { title: "状态", render: (_, row) => <TokenStateTag token={row} /> },
          { title: "", render: (_, row) => !row.revoked_at && row.exp > Date.now() / 1000 &&
            <Popconfirm title="立即吊销该跨团队令牌？" okText="吊销" cancelText="取消" onConfirm={() => remove.mutate(row)}>
              <Button type="link" size="small" danger>吊销</Button>
            </Popconfirm> },
        ]} />
    </Space>
    <Modal open={!!modal} title={modal?.client ? "为 " + modal.client.name + " 重新签发" : "签发跨团队令牌"}
      destroyOnHidden footer={null} onCancel={() => !issue.isPending && setModal(undefined)}>
      <Form<IssueForm> form={form} preserve={false} layout="vertical" onFinish={values => issue.mutate(values)}
        initialValues={{ workspaces: modal?.client?.workspaces ?? [], workspace: modal?.client?.workspaces[0], hours: 24 }}>
        {!modal?.client && <Form.Item name="name" label="接入端名称" rules={[{ required: true, whitespace: true, message: "请填写接入端名称" }]}>
          <Input maxLength={80} /></Form.Item>}
        <Form.Item name="workspaces" label="团队范围" rules={[{ type: "array", required: true, min: 2, max: 20, message: "请选择 2 到 20 个团队" }]}>
          <Select disabled={!!modal?.client} mode="multiple" options={options} onChange={(values: string[]) => {
            if (!values.includes(form.getFieldValue("workspace"))) form.setFieldValue("workspace", values[0]);
          }} /></Form.Item>
        <Form.Item name="workspace" label="默认写入团队" rules={[{ required: true, message: "请选择默认团队" }]}>
          <Select options={options.filter(option => selected.includes(option.value))} /></Form.Item>
        <Form.Item name="hours" label="有效期（小时）" rules={[{ required: true, type: "integer", min: 1, max: 720, message: "请输入 1 到 720 之间的整数" }]}>
          <InputNumber min={1} max={720} /></Form.Item>
        {!modal?.client && <>
          <Form.Item name="device_id" label="设备标识（可选）"><Input /></Form.Item>
          <Form.Item name="device_type" label="设备类型"><Select allowClear options={DEVICE_TYPES.map(([value, label]) => ({ value, label }))} /></Form.Item>
          <Form.Item name="device_name" label="设备名称"><Input /></Form.Item>
          <Form.Item name="device_platform" label="系统平台"><Input /></Form.Item>
        </>}
        <Button type="primary" htmlType="submit" loading={issue.isPending}>确认签发</Button>
      </Form>
    </Modal>
    {created && <CreatedTokenModal created={created} onClose={() => { setCreated(undefined); issue.reset(); }} />}
  </Drawer>;
}
