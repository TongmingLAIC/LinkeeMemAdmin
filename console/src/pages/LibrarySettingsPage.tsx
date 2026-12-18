import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { App, Button, InputNumber, Space, Tag, Typography } from "antd";
import { send } from "../api/client";
import type { LibrarySettings } from "../api/types";
import { errorText, LoadError, useAdmin, useSession } from "../components/common";

export function LibrarySettingsPage({ base }: { base: string }) {
  const url = `${base}/settings`;
  const { message } = App.useApp();
  const account = useSession()?.user.username;
  const client = useQueryClient();
  const settings = useAdmin<LibrarySettings>("library-settings", url, { retry: false });
  const enabled = settings.data?.configured?.includes("recall.layer_quota");
  const [quota, setQuota] = useState<number | null>();
  const value = quota === undefined ? settings.data?.settings["recall.layer_quota"] : quota;
  const save = useMutation({
    mutationFn: (ratio: number) => send<LibrarySettings>("POST", url, { settings: { "recall.layer_quota": ratio } }),
    onSuccess: result => {
      client.setQueryData([account, "library-settings", url], result);
      setQuota(undefined);
      if (result.ignored?.includes("recall.layer_quota")) message.warning("引擎未应用此设置");
      else message.success("已保存当前库的召回比例");
    },
    onError: cause => message.error(errorText(cause, "保存失败")),
  });
  return <div style={{ padding: 16 }}>
    <LoadError error={settings.error} onRetry={() => void settings.refetch()} />
    {settings.data && <Typography.Paragraph>
      <Tag color={enabled ? "green" : "default"}>{enabled ? "已启用" : "未启用"}</Tag>
      {enabled ? "当前库已按保存的比例分配名额。" : "当前沿用原有召回排序。保存设置后启用团队记忆比例。"}
    </Typography.Paragraph>}
    <Typography.Paragraph>混合召回时，先按比例分配团队记忆名额，至少留一条。个人记忆不足时，团队记忆可补足结果。指定层级时此设置不生效。</Typography.Paragraph>
    <Space wrap>
      <label htmlFor="team-quota">团队记忆比例</label>
      <InputNumber id="team-quota" min={0} max={1} step={0.05} value={value} onChange={setQuota}
        disabled={!settings.data || save.isPending} />
      <Typography.Text type="secondary">{value == null ? "0 到 1" : `${Math.round(value * 100)}%`}</Typography.Text>
      <Button type="primary" loading={save.isPending} disabled={value == null || !settings.data}
        onClick={() => value != null && save.mutate(value)}>保存设置</Button>
    </Space>
  </div>;
}
