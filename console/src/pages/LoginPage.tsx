import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Form, Input, Segmented, Skeleton } from "antd";
import { ArrowRight, Lock, User, Users } from "lucide-react";
import { motion } from "motion/react";
import { needsSetup, signIn, signInMember, takeSignOutNotice } from "../api/client";
import { errorText } from "../components/common";
import { Brand } from "../layout/AppLayout";

const flow = ["管理平台签发令牌", "记忆服务校验", "智能体按人按团队读写"];

interface Values { username: string; password: string; confirm?: string }
interface MemberValues { workspace: string; person: string; password: string }
type Mode = "operator" | "member";

export function LoginPage() {
  const [mode, setMode] = useState<Mode>("operator");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [notice] = useState(() => takeSignOutNotice());
  const status = useQuery({ queryKey: ["setup-status"], queryFn: needsSetup, retry: false });
  const setup = status.data === true && mode === "operator";

  async function submit(values: Values) {
    setBusy(true); setError(undefined);
    try { await signIn(values.username.trim(), values.password, setup); }
    catch (cause) { setError(errorText(cause, "登录失败")); }
    finally { setBusy(false); }
  }

  async function submitMember(values: MemberValues) {
    setBusy(true); setError(undefined);
    try { await signInMember(values.workspace.trim(), values.person.trim(), values.password); }
    catch (cause) { setError(errorText(cause, "登录失败")); }
    finally { setBusy(false); }
  }

  const switchMode = (next: Mode) => { setMode(next); setError(undefined); };

  return <div className="login">
    <section className="login-hero">
      <motion.span className="orb" style={{ width: 420, height: 420, right: -120, top: -140, background: "radial-gradient(circle, rgba(61,108,184,.75), transparent 70%)" }}
        animate={{ scale: [1, 1.08, 1], opacity: [0.45, 0.6, 0.45] }} transition={{ duration: 9, repeat: Infinity, ease: "easeInOut" }} />
      <motion.span className="orb" style={{ width: 360, height: 360, left: -140, bottom: -160, background: "radial-gradient(circle, rgba(6,21,57,.9), transparent 70%)" }}
        animate={{ scale: [1.05, 1, 1.05] }} transition={{ duration: 11, repeat: Infinity, ease: "easeInOut" }} />
      <Brand inverse />
      <motion.div style={{ position: "relative" }} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.1 }}>
        <h1>让每个人的记忆<br />只给该看的人看</h1>
        <p>登记团队、成员和接入端，签发访问令牌，管理跨人授权和经验评审。记忆正文始终留在 LinkeeMem 里。</p>
      </motion.div>
      <div className="login-flow">{flow.map((step, index) => <motion.span key={step} style={{ display: "inline-flex", alignItems: "center", gap: 10 }}
        initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.3 + index * 0.12 }}>
        {index > 0 && <ArrowRight size={16} />}<span className="flow-step">{step}</span></motion.span>)}</div>
    </section>
    <section className="login-form">
      <motion.div className="login-form-inner" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
        {status.isLoading ? <Skeleton active /> : <>
          <Segmented block className="login-mode" value={mode} onChange={value => switchMode(value as Mode)}
            options={[{ value: "operator", label: "管理员登录" }, { value: "member", label: "成员登录" }]} />
          <h2>{setup ? "创建管理员" : mode === "member" ? "查看我的记忆" : "登录管理平台"}</h2>
          <p className="hint">{setup ? "第一次打开，先创建平台账号。这个账号只用来管理，不会写进记忆。"
            : mode === "member" ? "用团队标识、人员标识和管理员设置的登录密码进入，只能看到自己可见的记忆。"
              : "使用平台管理员账号登录"}</p>
          {status.error && <Alert type="error" showIcon message="连不上管理平台，请确认它已经启动" style={{ marginBottom: 16 }} />}
          {notice && !error && <Alert type="info" showIcon message={notice} style={{ marginBottom: 16 }} />}
          {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
          {mode === "operator"
            ? <Form<Values> layout="vertical" requiredMark={false} onFinish={submit} size="large" key={setup ? "setup" : "login"}>
              <Form.Item name="username" label="用户名" rules={[{ required: true, message: "请输入用户名" },
                ...(setup ? [{ pattern: /^[A-Za-z0-9_.-]{3,}$/, message: "用 3 位以上字母、数字、点、下划线或减号" }] : [])]}>
                <Input prefix={<User size={16} color="#94A3B8" />} autoComplete="username" placeholder="admin" />
              </Form.Item>
              <Form.Item name="password" label="密码" rules={[{ required: true, message: "请输入密码" }, ...(setup ? [{ min: 8, message: "密码至少 8 位" }] : [])]}>
                <Input.Password prefix={<Lock size={16} color="#94A3B8" />} autoComplete={setup ? "new-password" : "current-password"} />
              </Form.Item>
              {setup && <Form.Item name="confirm" label="确认密码" dependencies={["password"]} rules={[{ required: true, message: "请再输入一次密码" },
                ({ getFieldValue }) => ({ validator: (_, value) => !value || value === getFieldValue("password") ? Promise.resolve() : Promise.reject(new Error("两次输入的密码不一致")) })]}>
                <Input.Password prefix={<Lock size={16} color="#94A3B8" />} autoComplete="new-password" />
              </Form.Item>}
              <Button type="primary" htmlType="submit" loading={busy} block className="gradient-button">{setup ? "创建并进入" : "登录"}</Button>
            </Form>
            : <Form<MemberValues> layout="vertical" requiredMark={false} onFinish={submitMember} size="large" key="member">
              <Form.Item name="workspace" label="团队标识" rules={[{ required: true, whitespace: true, message: "请输入团队标识" }]}>
                <Input prefix={<Users size={16} color="#94A3B8" />} autoComplete="organization" placeholder="alpha" />
              </Form.Item>
              <Form.Item name="person" label="人员标识" rules={[{ required: true, whitespace: true, message: "请输入人员标识" }]}>
                <Input prefix={<User size={16} color="#94A3B8" />} autoComplete="username" placeholder="zhangsan" />
              </Form.Item>
              <Form.Item name="password" label="登录密码" rules={[{ required: true, message: "请输入登录密码" }]}>
                <Input.Password prefix={<Lock size={16} color="#94A3B8" />} autoComplete="current-password" />
              </Form.Item>
              <Button type="primary" htmlType="submit" loading={busy} block className="gradient-button">进入我的记忆</Button>
            </Form>}
        </>}
      </motion.div>
    </section>
  </div>;
}
