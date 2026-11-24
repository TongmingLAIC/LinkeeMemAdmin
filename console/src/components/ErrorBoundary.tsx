import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button, Result } from "antd";

/** A lazily loaded chunk that no longer exists (for example after a redeploy) fails with one of these messages. */
const chunkFailure = /dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk/i;

/** Keeps a failing page from blanking the whole console. Reset it by changing `key` (the route). */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Page crashed", error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const stale = chunkFailure.test(error.message);
    return <div className="panel" style={{ padding: 24 }}>
      <Result status={stale ? "info" : "error"}
        title={stale ? "页面资源加载失败" : "页面出错了"}
        subTitle={stale ? "控制台可能已经更新，或网络暂时中断。刷新后重试。" : "这一页遇到了意外错误，其他页面不受影响。"}
        extra={[
          <Button key="reload" type="primary" onClick={() => window.location.reload()}>刷新页面</Button>,
          ...(stale ? [] : [<Button key="retry" onClick={() => this.setState({ error: undefined })}>重试</Button>]),
        ]} />
    </div>;
  }
}
