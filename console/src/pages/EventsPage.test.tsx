import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "antd";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { EventsPage } from "./EventsPage";

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("../api/client", async importOriginal => ({
  ...(await importOriginal<typeof import("../api/client")>()), api: mocks.api,
  currentSession: () => ({ token: "test", user: { username: "operator" } }),
}));
beforeAll(() => {
  const computed = window.getComputedStyle;
  window.getComputedStyle = element => computed(element);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const event = { id: "evt1", keys: [{ kind: "order", value: "JD115" }], start: 1760000000, end: 1760000090 };
function show() {
  mocks.api.mockImplementation(async (path: string) => {
    if (path === "/api/personal/events") return { events: [event] };
    const next = path.includes("cursor=next");
    return { events: [{ ...event, members: [{ id: "r", type: "sms", at: event.end, text: next ? "包裹已签收" : "准备发货" }] }],
      cursor: next ? null : "next" };
  });
  render(<QueryClientProvider client={new QueryClient()}><App><EventsPage base="/api/personal" /></App></QueryClientProvider>);
}
describe("只读事件浏览", () => {
  it("从列表打开来源记录并翻页", async () => {
    show();
    fireEvent.click(await screen.findByText("evt1"));
    expect(await screen.findByText("准备发货")).toBeInTheDocument();
    expect(mocks.api).toHaveBeenCalledWith("/api/personal/event?id=evt1");
    fireEvent.click(screen.getByRole("button", { name: "下一页记录" }));
    expect(await screen.findByText("包裹已签收")).toBeInTheDocument();
    expect(mocks.api).toHaveBeenCalledWith("/api/personal/event?id=evt1&cursor=next");
  }, 15000);
  it("按完整单号查找", async () => {
    show();
    await screen.findByText("evt1");
    fireEvent.change(screen.getByLabelText("按单号查找事件"), { target: { value: "JD115" } });
    fireEvent.click(screen.getByRole("button", { name: "查找事件" }));
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith("/api/personal/event?key=JD115"));
  }, 15000);
});
