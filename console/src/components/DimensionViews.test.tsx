import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GraphView } from "../api/types";

// 图谱页的数据接口换成手工给的：要查的正是“数据没回来时这一块不渲染、回来再挂上”这个真实流程。
const mockData = vi.hoisted(() => ({ view: undefined as GraphView | undefined, whole: undefined as GraphView | undefined }));
vi.mock("./common", async importOriginal => ({
  ...(await importOriginal<typeof import("./common")>()),
  useAdmin: (_key: string, path: string) => {
    const data = path.includes("/view/graph?") ? (path.includes("full=1") ? mockData.whole : mockData.view) : undefined;
    return { data, error: null, isSuccess: data !== undefined, refetch: () => Promise.resolve() };
  },
}));
import { DimensionViews } from "./DimensionViews";

const irene = { id: "irene", label: "伊雷娜·约里奥-居里", type: "人物", props: {} };
const marie = { id: "marie", label: "玛丽·居里", type: "人物", props: {} };
const lab = { id: "lab", label: "巴黎镭研究所", type: "机构", props: {} };
const whole: GraphView = {
  workspace: "curie", nodes: 3, edges: 2, nodeTypes: { 人物: 2, 机构: 1 }, relations: { 母亲: 1, 工作于: 1 },
  entities: [], around: null, missing: "",
  graph: {
    nodes: [irene, marie, lab].map(({ id, label, type }) => ({ id, label, type })),
    edges: [{ source: "irene", target: "marie", relation: "母亲", weight: 1 }, { source: "marie", target: "lab", relation: "工作于", weight: 1 }],
    truncated: false,
  },
};

afterEach(cleanup);

describe("graph page", () => {
  const page = () => <DimensionViews base="/api/workspaces/curie" />;
  const toggle = () => screen.getByRole("button", { name: /收起|展开/ });

  it("keeps the whole graph folded while another entity is picked, and opens it again on the next visit", async () => {
    mockData.view = whole;
    mockData.whole = whole;
    const view = render(page());
    fireEvent.click(screen.getByRole("radio", { name: "图谱" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "收起" })).toHaveAttribute("aria-expanded", "true"));
    fireEvent.click(screen.getByRole("button", { name: "收起" }));
    expect(toggle()).toHaveTextContent("展开");
    expect(toggle()).toHaveAttribute("aria-expanded", "false");

    /** 搜索或选实体都换一个接口地址：数据没回来之前这一块整块不渲染，回来了再挂上。 */
    const reload = (action: () => void, next: GraphView) => {
      mockData.view = undefined;
      action();
      expect(screen.queryByRole("button", { name: /收起|展开/ })).not.toBeInTheDocument();
      mockData.view = next;
      view.rerender(page());
    };

    reload(() => {
      const input = screen.getByPlaceholderText("按名称或标识搜实体");
      fireEvent.change(input, { target: { value: "玛丽" } });
      fireEvent.keyDown(input, { key: "Enter" });
    }, { ...whole, entities: [marie] });
    await waitFor(() => expect(toggle()).toHaveTextContent("展开"));
    expect(toggle()).toHaveAttribute("aria-expanded", "false");

    reload(() => fireEvent.click(document.querySelector(".memory-list li")!), { ...whole, entities: [marie] });
    await waitFor(() => expect(toggle()).toHaveTextContent("展开"));
    // 收起的图不会被顶开，但选中的实体跟着换了。
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(document.querySelector(".whole-graph-fold .wg-node.is-selected")).toHaveAttribute("aria-label", "玛丽·居里，人物");
    expect(document.querySelector(".whole-graph-fold .wg-edge.is-on")).not.toBeNull();

    // 换到别的页签再回来：恢复默认展开。
    fireEvent.click(screen.getByRole("radio", { name: "知识库" }));
    fireEvent.click(screen.getByRole("radio", { name: "图谱" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "收起" })).toHaveAttribute("aria-expanded", "true"));
    view.unmount();
  }, 15000);
});
