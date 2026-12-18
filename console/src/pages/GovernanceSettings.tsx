import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { App, Button, InputNumber, Space, Switch } from "antd";
import { send } from "../api/client";
import { errorText, LoadError, useAdmin } from "../components/common";

const fields = [
  { key: "conflict.check_on_write", label: "写入时检测冲突", boolean: true },
  { key: "conflict.low", label: "冲突相似度下限", min: 0, max: 1, step: 0.01 },
  { key: "conflict.high", label: "冲突相似度上限", min: 0, max: 1, step: 0.01 },
  { key: "tidy.interval_hours", label: "整理间隔（小时）", min: 1, max: 168 },
  { key: "tidy.auto_member", label: "自动整理个人层", boolean: true },
  { key: "tidy.auto_fold", label: "自动折叠原话", boolean: true },
  { key: "tidy.model_judge", label: "用模型判断冲突", boolean: true },
  { key: "departure.purge_days", label: "离职资料保留天数", min: 1 },
];
type Values = Record<string, number | boolean>;
export function GovernanceSettings({ base }: { base: string }) {
  const { message } = App.useApp();
  const settings = useAdmin<{settings: Values; ignored?: string[]}>("library-settings", base + "/settings", { retry: false });
  const [changes, setChanges] = useState<Values>({});
  const write = useMutation({
    mutationFn: () => send<{ ignored?: string[] }>("POST", base + "/settings", { settings: changes }),
    onSuccess: async result => {
      await settings.refetch();
      setChanges({});
      if (result.ignored?.length) void message.warning("未应用的设置：" + result.ignored.join("、"));
      else void message.success("已保存治理设置");
    },
    onError: error => void message.error(errorText(error, "保存失败")),
  });
  const values = { ...settings.data?.settings, ...changes };
  const valid = Number(values["conflict.low"]) <= Number(values["conflict.high"]);
  return <Space direction="vertical">
    <LoadError error={settings.error} onRetry={() => void settings.refetch()} />
    {fields.filter(field => field.key in values && (base !== "/api/personal" || !field.key.startsWith("departure."))).map(field =>
      <Space key={field.key}><label htmlFor={field.key}>{field.label}</label>
        {field.boolean ? <Switch id={field.key} checked={values[field.key] === true} disabled={write.isPending}
          onChange={v => setChanges(prev => ({ ...prev, [field.key]: v }))} /> :
          <InputNumber id={field.key} value={Number(values[field.key])} min={field.min} max={field.max} step={field.step ?? 1}
            disabled={write.isPending} onChange={v => { if (v !== null) setChanges(prev => ({ ...prev, [field.key]: v })); }} />}
      </Space>)}
    {!valid && settings.data && <span>冲突相似度下限应小于或等于上限。</span>}
    <Button disabled={!Object.keys(changes).length || !valid} loading={write.isPending} onClick={() => write.mutate()}>保存治理设置</Button>
  </Space>;
}
