import { useEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Form, Input, Space, Typography } from "antd";
import { PlugZap } from "lucide-react";
import { send } from "../api/client";
import type { EngineStatus, Settings } from "../api/types";
import { errorText, Health, LoadError, Mono, Page, PageHeader, useAdmin, useSession } from "../components/common";

interface Values { engineUrl: string; adminToken?: string }

export function ConnectionPage() {
  const { message } = App.useApp();
  const client = useQueryClient(), account = useSession()?.user.username;
  const settings = useAdmin<Settings>("settings", "/api/settings");
  const [form] = Form.useForm<Values>();
  const data = settings.data;

  useEffect(() => { if (data) form.setFieldsValue({ engineUrl: data.engineUrl, adminToken: "" }); }, [data, form]);

  const check = useMutation({ mutationFn: () => send<EngineStatus>("POST", "/api/engine/check") });
  const save = useMutation({
    mutationFn: (values: Values) => send<Settings>("PUT", "/api/settings", { engineUrl: values.engineUrl.trim(), adminToken: values.adminToken?.trim() ?? "" }),
    onSuccess: () => { message.success("连接已保存"); void client.invalidateQueries({ queryKey: [account] }); check.mutate(); },
    onError: cause => message.error(errorText(cause, "保存失败")),
  });
  // 打开页面时检测一次
  useEffect(() => { if (data?.hasToken) check.mutate(); }, [data?.hasToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const status = check.data;
  const envSnippet = `LINKEE_AUTH_PUBLIC_KEY_FILE=${data?.publicKeyPath ?? "<管理平台>/data/keys/public.pem"}\nLINKEE_ADMIN_TOKEN=<与下面的管理令牌相同，至少 16 个字符>`;

  return <Page>
    <PageHeader title="记忆服务连接" description="个人模式直接填 LINKEE_MCP_TOKEN，就能在「记忆库」里查看和删除记忆；需要按人、按团队隔离时，把公钥配给记忆服务（团队模式），再填 LINKEE_ADMIN_TOKEN。" />
    <LoadError error={settings.error} onRetry={() => void settings.refetch()} />
    <div className="split">
      <div className="panel">
        <div className="panel-head"><div><h3>连接设置</h3><p>平台用管理令牌调用记忆服务的 /admin。保存和检测时，如果引擎上的授权、吊销和平台记录不一致，会按平台记录整份写回去。</p></div>
          {status ? <Space>{status.version && <Mono>LinkeeMem {status.version}</Mono>}<Health ok={status.ok} /></Space> : check.isPending ? <Health ok={undefined} /> : null}</div>
        <div className="panel-body">
          {status && !status.ok && <Alert type="error" showIcon message={status.message} style={{ marginBottom: 16 }} />}
          {status?.ok && <Alert type="success" showIcon style={{ marginBottom: 16 }}
            message={status.mode === "personal"
              ? `已连通（个人模式，库 ${status.profile ?? "shared"}）。可以到「记忆库」查看和删除记忆。`
              : `已连通（团队模式）。引擎上有 ${status.grants} 条授权、${status.revoked} 条吊销。${status.reconciled ? "已按平台记录对齐。" : ""}`} />}
          <Form form={form} layout="vertical" requiredMark={false} onFinish={values => save.mutate(values)} disabled={!data}>
            <Form.Item name="engineUrl" label="记忆服务地址" rules={[{ required: true, message: "请输入地址" }, { pattern: /^https?:\/\//, message: "要以 http:// 或 https:// 开头" }]}>
              <Input placeholder="http://127.0.0.1:8765" />
            </Form.Item>
            <Form.Item name="adminToken" label="管理令牌 / 共享令牌" extra={data?.hasToken ? `已保存（末尾 ${data.tokenHint || "****"}）。留空表示不修改。` : "个人模式填 LINKEE_MCP_TOKEN，团队模式填 LINKEE_ADMIN_TOKEN"}
              rules={[{ required: !data?.hasToken, message: "请输入管理令牌" }, { min: 16, message: "至少 16 个字符" }]}>
              <Input.Password placeholder={data?.hasToken ? "留空不修改" : "至少 16 个字符"} autoComplete="new-password" />
            </Form.Item>
            <Space>
              <Button type="primary" htmlType="submit" loading={save.isPending} className="gradient-button">保存</Button>
              <Button icon={<PlugZap size={14} />} loading={check.isPending} disabled={!data?.hasToken} onClick={() => check.mutate()}>检测连接</Button>
            </Space>
          </Form>
        </div>
      </div>
      <div className="panel">
        <div className="panel-head"><div><h3>记忆服务这一侧</h3><p>启动 LinkeeMem 的 HTTP 服务前设置这两个环境变量。私钥只留在管理平台本机。</p></div></div>
        <div className="panel-body">
          <Typography.Paragraph copyable={{ text: envSnippet }} className="code-block" style={{ margin: 0 }}>{envSnippet}</Typography.Paragraph>
          <dl className="kv" style={{ marginTop: 16 }}>
            <dt>公钥文件</dt><dd><Mono>{data?.publicKeyPath ?? "—"}</Mono></dd>
            <dt>生效范围</dt><dd>配置后，记忆服务的 HTTP 入口 /mcp 只接受本平台签发的令牌；本地 stdio 不经过这道校验。</dd>
          </dl>
        </div>
      </div>
    </div>
  </Page>;
}
