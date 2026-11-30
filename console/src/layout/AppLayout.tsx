import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button, Drawer, Dropdown, Layout, Menu, type MenuProps } from "antd";
import { ChevronRight, Database, LogOut, Menu as MenuIcon, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { signOut, type Session } from "../api/client";
import type { Overview } from "../api/types";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { useAdmin } from "../components/common";
import { findNav, navigationFor } from "../navigation";

const COLLAPSED_KEY = "linkee.admin.sider";
const NARROW = "(max-width: 767.98px)";

/** 窄屏标记。同时监听 resize 和媒体查询，不是每个浏览器调整窗口时都会触发媒体查询事件。 */
function subscribeNarrow(onChange: () => void) {
  const query = window.matchMedia(NARROW);
  query.addEventListener("change", onChange);
  window.addEventListener("resize", onChange);
  return () => { query.removeEventListener("change", onChange); window.removeEventListener("resize", onChange); };
}
function useNarrow() {
  return useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW).matches);
}

function initialCollapsed(): boolean {
  try { return localStorage.getItem(COLLAPSED_KEY) === "1"; } catch { return false; }
}

export function Brand({ compact = false, inverse = false }: { compact?: boolean; inverse?: boolean }) {
  return <div className="brand" style={inverse ? { padding: 0, position: "relative" } : undefined}>
    <span className="brand-mark" style={inverse ? { background: "rgba(255,255,255,.18)", boxShadow: "none" } : undefined}><Database size={16} strokeWidth={2.4} /></span>
    {!compact && <span className="brand-name" style={inverse ? { color: "#fff" } : undefined}>
      LinkeeMem 管理平台<small style={inverse ? { color: "#B9C7E3" } : undefined}>Memory Admin</small></span>}
  </div>;
}

export function AppLayout({ session, children }: { session: Session; children: ReactNode }) {
  const location = useLocation(), navigate = useNavigate();
  const mobile = useNarrow();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [drawer, setDrawer] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  // 侧栏跟着记忆服务的模式走。这里和总览页用的是同一个查询，不会多发请求。
  const overview = useAdmin<Overview>("overview", "/api/overview", { retry: false });
  const mode = overview.data?.engine?.ok ? overview.data.engine.mode : undefined;
  // 面包屑按全部入口找，菜单只亮当前模式下有的那一项。
  const current = findNav(location.pathname);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll(); window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => { try { localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0"); } catch { /* 可选 */ } }, [collapsed]);
  useEffect(() => setDrawer(false), [location.pathname]);

  const items: MenuProps["items"] = navigationFor(mode).map(group => {
    const entries = group.items.map(item => ({ key: item.path, icon: <item.icon size={16} strokeWidth={1.8} />, label: item.label }));
    return group.label ? { type: "group" as const, key: group.key, label: group.label, children: entries } : { type: "group" as const, key: group.key, children: entries };
  });

  const sider = (compact: boolean) => <>
    <Brand compact={compact} />
    <Menu className="app-menu" mode="inline" inlineCollapsed={compact} items={items} selectedKeys={current ? [current.path] : []}
      onClick={({ key }) => navigate(key)} />
  </>;
  const width = mobile ? 0 : collapsed ? 72 : 232;
  const detail = current && location.pathname !== current.path ? decodeURIComponent(location.pathname.slice(current.path.length + 1)) : undefined;

  return <Layout>
    {!mobile && <Layout.Sider className="app-sider" width={232} collapsedWidth={72} collapsed={collapsed} trigger={null} theme="light">{sider(collapsed)}</Layout.Sider>}
    <Drawer placement="left" width={248} open={mobile && drawer} onClose={() => setDrawer(false)} styles={{ body: { padding: 0 } }} closable={false}>{sider(false)}</Drawer>
    <Layout className="app-main" style={{ marginLeft: width }}>
      <header className={`app-header ${scrolled ? "is-scrolled" : ""}`}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Button type="text" aria-label={mobile ? "打开菜单" : collapsed ? "展开侧栏" : "折叠侧栏"}
            icon={mobile ? <MenuIcon size={18} /> : collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            onClick={() => mobile ? setDrawer(true) : setCollapsed(value => !value)} />
          <nav className="crumbs" aria-label="当前位置">
            {current?.group && <><span>{current.group}</span><ChevronRight size={14} aria-hidden="true" /></>}
            {detail ? <><a onClick={() => navigate(current!.path)}>{current!.label}</a><ChevronRight size={14} aria-hidden="true" /><strong aria-current="page">{detail}</strong></>
              : <strong aria-current="page">{current?.label ?? "总览"}</strong>}
          </nav>
        </div>
        <Dropdown trigger={["click"]} placement="bottomRight" menu={{ items: [
          { key: "who", disabled: true, label: <div className="account-card"><strong>{session.user.username}</strong><span>平台管理员</span></div> },
          { type: "divider" },
          { key: "logout", icon: <LogOut size={14} />, label: "退出登录", onClick: () => void signOut() },
        ] }}>
          <button type="button" className="avatar-button" aria-label={`账户：${session.user.username}`}>
            <span className="avatar">{session.user.username.slice(0, 1).toUpperCase()}</span>
          </button>
        </Dropdown>
      </header>
      <main className="content"><ErrorBoundary key={location.pathname}>{children}</ErrorBoundary></main>
    </Layout>
  </Layout>;
}
