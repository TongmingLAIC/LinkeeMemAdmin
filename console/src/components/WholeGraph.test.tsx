import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WholeGraph as WholeGraphData } from "../api/types";
import { WholeGraph, WholeGraphCard } from "./WholeGraph";

const graph = (count = 3, relations = [[0, 1], [1, 2]] as [number, number][]): WholeGraphData => ({
  nodes: Array.from({ length: count }, (_, index) => ({ id: `n${index}`, label: `实体${index}`, type: index ? "机构" : "人物" })),
  edges: relations.map(([source, target], index) => ({ source: `n${source}`, target: `n${target}`, relation: `关系${index}`, weight: 1 })),
  truncated: false,
});

// vitest 不自动卸载上一轮渲染的页面，不清理的话下一轮会找到两个同名元素。
afterEach(cleanup);

const svg = () => screen.getByRole("group", { name: "图谱全图" });
const classes = (selector: string) => [...svg().querySelectorAll(selector)].map(node => node.getAttribute("class") ?? "");
const names = () => [...svg().querySelectorAll(".wg-name")].map(node => node.textContent);

describe("whole graph", () => {
  it("draws every entity, relation and relation name", () => {
    render(<WholeGraph graph={graph()} counts={{ 人物: 1, 机构: 2 }} selected="" onSelect={() => undefined} />);
    expect(svg().querySelectorAll(".wg-node")).toHaveLength(3);
    expect(svg().querySelectorAll(".wg-edge")).toHaveLength(2);
    expect(names()).toEqual(["实体0", "实体1", "实体2"]);
    expect([...svg().querySelectorAll(".wg-relation")].map(node => node.textContent)).toEqual(["关系0", "关系1"]);
    // 每个实体都能用键盘选中，读屏软件读得出名字和类型。
    expect(screen.getByRole("button", { name: "实体1，机构" })).toBeInTheDocument();
  });

  it("selects an entity when it is clicked and clears the selection from the background", () => {
    const onSelect = vi.fn();
    render(<WholeGraph graph={graph()} counts={{ 人物: 1, 机构: 2 }} selected="" onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("button", { name: "实体2，机构" }));
    expect(onSelect).toHaveBeenLastCalledWith("n2");
    // 按下空白处没有拖动，就是点了一下空白。测试环境没有 PointerEvent，用鼠标事件带上 pointerId 代替。
    const pointer = (type: string, target: Element) => {
      const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: 5, clientY: 5 });
      Object.defineProperty(event, "pointerId", { value: 1 });
      fireEvent(target, event);
    };
    pointer("pointerdown", svg().querySelector(".wg-hit")!);
    pointer("pointerup", svg());
    expect(onSelect).toHaveBeenLastCalledWith("");
  });

  it("highlights the relations of the selected entity and names the ones that had no room", () => {
    const data = graph(4, [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2]]);
    const { rerender } = render(<WholeGraph graph={data} counts={{ 人物: 1, 机构: 3 }} selected="" onSelect={() => undefined} />);
    expect(classes(".wg-edge").every(name => !name.includes("is-on") && !name.includes("is-off"))).toBe(true);
    rerender(<WholeGraph graph={data} counts={{ 人物: 1, 机构: 3 }} selected="n1" onSelect={() => undefined} />);
    // 连着 n1 的两条高亮，其余变淡。
    expect(classes(".wg-edge").filter(name => name.includes("is-on"))).toHaveLength(2);
    expect(classes(".wg-edge").filter(name => name.includes("is-off"))).toHaveLength(3);
    expect(classes(".wg-node").filter(name => name.includes("is-selected"))).toHaveLength(1);
  });

  it("hides names on a crowded graph except around the selection", () => {
    const nodes = Array.from({ length: 80 }, (_, index) => ({ id: `n${index}`, label: `实体${index}`, type: "人物" }));
    const edges = Array.from({ length: 79 }, (_, index) => ({ source: `n${index}`, target: `n${index + 1}`, relation: "下一步", weight: 1 }));
    const data = { nodes, edges, truncated: false };
    const { rerender } = render(<WholeGraph graph={data} counts={{ 人物: 80 }} selected="" onSelect={() => undefined} />);
    expect(names()).toEqual([]);
    rerender(<WholeGraph graph={data} counts={{ 人物: 80 }} selected="n40" onSelect={() => undefined} />);
    // 选中那个和它两边的邻居。
    expect(names()).toEqual(["实体39", "实体40", "实体41"]);
  });

  it("still draws when a type is missing from the counts", () => {
    render(<WholeGraph graph={graph()} counts={{}} selected="" onSelect={() => undefined} />);
    expect(svg().querySelectorAll(".wg-dot")).toHaveLength(3);
  });
});

describe("whole graph card", () => {
  const counts = { 人物: 2, 机构: 2 };
  const data = graph(4, [[0, 1], [1, 2], [2, 3], [3, 0]]);
  /** 图谱页里折叠状态记在上一层，这里照同样的办法放一个带状态的壳。 */
  function Panel({ truncated = false }: { truncated?: boolean }) {
    const [folded, setFolded] = useState(false);
    return <WholeGraphCard graph={{ ...data, truncated }} total={{ nodes: 40, edges: 60 }} counts={counts} selected="" onSelect={() => undefined}
      folded={folded} onFold={setFolded} />;
  }
  const fold = () => screen.getByRole("button", { name: "收起" });
  const unfold = () => screen.getByRole("button", { name: "展开" });

  it("is open by default, folds and opens again without redrawing", () => {
    const { container } = render(<Panel />);
    const body = document.getElementById(fold().getAttribute("aria-controls")!)!;
    expect(fold()).toHaveAttribute("aria-expanded", "true");
    expect(body).not.toHaveAttribute("hidden");
    expect(container.querySelectorAll(".wg-node")).toHaveLength(4);
    expect(screen.getByText("滚轮缩放，拖动平移")).toBeInTheDocument();
    fireEvent.click(fold());
    expect(unfold()).toHaveAttribute("aria-expanded", "false");
    expect(unfold()).toHaveAttribute("aria-controls", body.id);
    expect(body).toHaveAttribute("hidden");
    // 收起只是不显示，图还在，读屏软件也读不到；操作提示跟着藏起来。
    expect(container.querySelectorAll(".wg-node")).toHaveLength(4);
    expect(screen.queryByRole("group", { name: "图谱全图" })).not.toBeInTheDocument();
    expect(screen.queryByText("滚轮缩放，拖动平移")).not.toBeInTheDocument();
    fireEvent.click(unfold());
    expect(fold()).toHaveAttribute("aria-expanded", "true");
    expect(body).not.toHaveAttribute("hidden");
    expect(screen.getByRole("group", { name: "图谱全图" })).toBeInTheDocument();
    expect(screen.getByText("滚轮缩放，拖动平移")).toBeInTheDocument();
  });

  it("says when only the best connected entities fit in the picture", () => {
    render(<Panel truncated />);
    expect(screen.getByText("共 40 个实体、60 条关系，图中是连接最多的 4 个实体。")).toBeInTheDocument();
  });
});
