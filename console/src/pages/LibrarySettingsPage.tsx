import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { App, Button, Checkbox, InputNumber, Select, Space, Switch, Tag, Typography } from "antd";
import { send } from "../api/client";
import type { LibrarySettings, RecallInclude } from "../api/types";
import { errorText, LoadError, useAdmin, useSession } from "../components/common";

export function LibrarySettingsPage({ base, eventControls }: { base: string; eventControls?: boolean }) {
  const url = `${base}/settings`;
  const { message } = App.useApp();
  const account = useSession()?.user.username;
  const client = useQueryClient();
  const settings = useAdmin<LibrarySettings>("library-settings", url, { retry: false });
  const enabled = settings.data?.configured?.includes("recall.layer_quota");
  const [include, setInclude] = useState<RecallInclude[]>();
  const [quota, setQuota] = useState<number | null>();
  const value = quota === undefined ? settings.data?.settings["recall.layer_quota"] : quota;
  const save = useMutation({
    mutationFn: (updates: Partial<LibrarySettings["settings"]>) => send<LibrarySettings>("POST", url, { settings: updates }),
    onSuccess: (result, updates) => {
      client.setQueryData([account, "library-settings", url], result);
      if ("recall.include" in updates) setInclude(undefined);
      if ("recall.layer_quota" in updates) setQuota(undefined);
      if (result.ignored?.length) message.warning("引擎未应用此设置");
      else message.success("已保存当前库的设置");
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
        onClick={() => value != null && save.mutate({ "recall.layer_quota": value })}>保存设置</Button>
    </Space>
    {eventControls && settings.data && <Space wrap style={{ display: "flex", marginTop: 16 }}>
      <span>默认召回内容</span>
      <Checkbox.Group<RecallInclude> value={include ?? settings.data.settings["recall.include"] ?? ["memory"]}
        onChange={setInclude} disabled={save.isPending}
        options={[{ value: "memory", label: "记忆" }, { value: "records", label: "记录" },
          { value: "events", label: "事件" }, { value: "evidence", label: "证据" }]} />
      <Button disabled={!include?.length || save.isPending}
        onClick={() => include && save.mutate({ "recall.include": include })}>保存召回内容</Button>
    </Space>}
    {typeof settings.data?.settings["terms.protect"] === "boolean" && <div style={{ marginTop: 16 }}>
      <Space>
        <label htmlFor="protect-terms">生成经验时保护术语</label>
        <Switch id="protect-terms" checked={settings.data.settings["terms.protect"]} disabled={save.isPending}
          onChange={value => save.mutate({ "terms.protect": value })} />
      </Space>
    </div>}
    {settings.data?.settings["recall.project_default"] && <div style={{ marginTop: 16 }}>
      <Space>
        <label htmlFor="project-default">默认召回范围</label>
        <Select id="project-default" style={{ width: 200 }} value={settings.data.settings["recall.project_default"]}
          disabled={save.isPending} options={[{ value: "current", label: "当前项目及公共记忆" }, { value: "all", label: "全部可见项目" }]}
          onChange={value => save.mutate({ "recall.project_default": value })} />
      </Space>
    </div>}
    {typeof settings.data?.settings["materials.review"] === "boolean" && <div style={{ marginTop: 16 }}>
      <Space>
        <label htmlFor="materials-review">成员上传资料先审核</label>
        <Switch id="materials-review" checked={settings.data.settings["materials.review"]} disabled={save.isPending}
          onChange={value => save.mutate({ "materials.review": value })} />
      </Space>
      <Typography.Paragraph type="secondary" style={{ marginTop: 4 }}>
        打开后，非管理员上传的文档和数据表进入“变更记录”的待审资料，管理员通过后才导入并可检索；管理员上传直接生效。
      </Typography.Paragraph>
    </div>}
    {typeof settings.data?.settings["graph.extract"] === "boolean" && <div style={{ marginTop: 16 }}>
      <Space>
        <label htmlFor="graph-extract">后台从资料抽取图谱关系</label>
        <Switch id="graph-extract" checked={settings.data.settings["graph.extract"]} disabled={save.isPending}
          onChange={value => save.mutate({ "graph.extract": value })} />
      </Space>
      <Typography.Paragraph type="secondary" style={{ marginTop: 4 }}>
        打开后，后台沉淀会从上传的资料片段中抽取主体—关系—客体并写入图谱；每条关系都要有原文引文，
        资料被替换或撤回时关系随之归档。团队层沿用“团队记忆发布策略”：auto 直接生效，review 先进待审。
      </Typography.Paragraph>
    </div>}
  </div>;
}
