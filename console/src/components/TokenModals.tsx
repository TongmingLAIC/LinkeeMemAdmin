import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Descriptions, Form, InputNumber, Modal, Segmented, Space, Tag, Typography } from "antd";
import { send } from "../api/client";
import { deviceTypeLabel, type Client, type Created, type Settings } from "../api/types";
import { errorText, formatTime, Mono, RoleTag, useAdmin, useSession } from "./common";

const presets = [{ value: 8, label: "8 小时" }, { value: 24, label: "1 天" }, { value: 168, label: "7 天" }, { value: 720, label: "30 天" }, { value: 0, label: "自定义" }];

/** 给一个接入端签发令牌：先选有效期，签发后显示一次令牌。 */
export function IssueTokenModal({ workspace, client, onClose }: { workspace: string; client?: Client; onClose: () => void }) {
  const { message } = App.useApp();
  const query = useQueryClient(), account = useSession()?.user.username;
  const [preset, setPreset] = useState(24), [custom, setCustom] = useState<number | null>(48);
  const [created, setCreated] = useState<Created>();
  const hours = preset || custom || 0;

  const issue = useMutation({
    mutationFn: () => send<Created>("POST", `/api/workspaces/${encodeURIComponent(workspace)}/tokens`, { client_id: client!.id, hours }),
    onSuccess: result => { setCreated(result); void query.invalidateQueries({ queryKey: [account] }); },
    onError: cause => message.error(errorText(cause, "签发失败")),
  });
  const close = () => { setCreated(undefined); setPreset(24); onClose(); };

  if (created) return <CreatedTokenModal created={created} onClose={close} />;
  return <Modal title="签发访问令牌" open={!!client} onCancel={close} okText="签发" cancelText="取消" confirmLoading={issue.isPending}
    okButtonProps={{ disabled: hours < 1 || hours > 720 }} onOk={() => issue.mutate()} destroyOnHidden>
    {client && <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Descriptions column={1} size="small" bordered items={[
        { key: "who", label: "成员", children: <>{client.display_name} <Mono>{client.person}</Mono></> },
        { key: "client", label: "接入端", children: <Mono>{client.name}</Mono> },
        { key: "role", label: "角色", children: <RoleTag role={client.role} /> },
        ...(client.device_id || client.device_type || client.device_name ? [{
          key: "device",
          label: "绑定设备",
          children: <Space size={6} wrap>
            <Tag color="cyan" bordered={false}>{deviceTypeLabel(client.device_type)}</Tag>
            <span>{client.device_name || client.device_id || client.name}</span>
            {client.device_id ? <Mono>{client.device_id}</Mono> : null}
            {client.device_platform ? <Tag bordered={false}>{client.device_platform}</Tag> : null}
            {client.device_layer === "team" ? <Tag color="blue" bordered={false}>团队共享设备</Tag> : null}
          </Space>,
        }] : []),
      ]} />
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {client.device_id || client.device_type || client.device_name
          ? "签出的令牌会锁定上面的设备身份（verified），客户端请求头不能改写。"
          : "未绑定设备时，端侧仍可在连接时通过 X-Linkee-Device-* 请求头或 clientInfo 上报设备来源。"}
      </Typography.Text>
      <Form layout="vertical">
        <Form.Item label="有效期" extra="最长 30 天（720 小时）。到期后需要重新签发。" style={{ marginBottom: 0 }}>
          <Space direction="vertical" size={8}>
            <Segmented<number> value={preset} onChange={setPreset} options={presets} />
            {preset === 0 && <InputNumber min={1} max={720} precision={0} value={custom} onChange={setCustom} addonAfter="小时" style={{ width: 200 }} />}
          </Space>
        </Form.Item>
      </Form>
    </Space>}
  </Modal>;
}

/** 令牌只显示这一次。 */
export function CreatedTokenModal({ created, onClose }: { created: Created; onClose: () => void }) {
  const settings = useAdmin<Settings>("settings", "/api/settings");
  const endpoint = `${settings.data?.engineUrl ?? "http://127.0.0.1:8765"}/mcp`;
  return <Modal title="令牌已签发" open onCancel={onClose} maskClosable={false} width={620}
    footer={<Button type="primary" onClick={onClose}>我已保存</Button>}>
    <Space direction="vertical" size={14} style={{ width: "100%" }}>
      <Alert type="warning" showIcon message="请立即复制并妥善保存。关闭后无法再次查看；没复制下来就吊销后重签。" />
      <Typography.Paragraph copyable={{ text: created.token }} className="code-block" style={{ margin: 0 }}>{created.token}</Typography.Paragraph>
      <div className="endpoint-box" style={{ margin: 0 }}>
        <span>在智能体的 MCP 配置里使用</span>
        <Typography.Text copyable={{ text: endpoint }}><Mono>{endpoint}</Mono></Typography.Text>
        <small>请求头：<Mono>Authorization: Bearer &lt;上面的令牌&gt;</Mono>。可选设备头：<Mono>X-Linkee-Device-Id / Type / Name</Mono>。到期时间 {formatTime(created.exp)}。</small>
      </div>
    </Space>
  </Modal>;
}
