import type { ReactNode } from "react";
import { Button, Tag } from "antd";
import { LogOut } from "lucide-react";
import { signOut, type Session } from "../api/client";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { Brand } from "./AppLayout";

/** 成员登录后的外壳：没有管理菜单，只有品牌、成员身份和退出。 */
export function MemberLayout({ session, children }: { session: Session; children: ReactNode }) {
  const name = session.user.kind === "member" ? session.user.displayName || session.user.username : session.user.username;
  const workspace = session.user.kind === "member" ? session.user.workspace : "";
  return <div className="member-shell">
    <header className="member-header">
      <div className="brand">
        <span className="brand-mark">记</span>
        <span className="brand-name">LinkeeMem 我的记忆<small>My Memory</small></span>
      </div>
      <div className="member-account">
        {workspace && <Tag bordered={false}>{workspace}</Tag>}
        <span className="member-name">{name}</span>
        <Button size="small" icon={<LogOut size={14} />} onClick={() => void signOut()}>退出</Button>
      </div>
    </header>
    <main className="content member-content"><ErrorBoundary>{children}</ErrorBoundary></main>
  </div>;
}

export { Brand };
