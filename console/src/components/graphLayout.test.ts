import { describe, expect, it } from "vitest";
import type { WholeEdge, WholeGraph } from "../api/types";
import { GRAPH_HEIGHT, GRAPH_WIDTH, edgePoint, layoutGraph, nodeLabel, textWidth, typeColors } from "./graphLayout";

const link = (source: string, target: string, relation = "关系"): WholeEdge => ({ source, target, relation, weight: 1 });
const sample = (): WholeGraph => ({
  nodes: [
    { id: "irene", label: "伊雷娜·约里奥-居里", type: "人物" }, { id: "marie", label: "玛丽·居里", type: "人物" },
    { id: "pierre", label: "皮埃尔·居里", type: "人物" }, { id: "fred", label: "弗雷德里克·约里奥-居里", type: "人物" },
    { id: "lab", label: "巴黎镭研究所", type: "机构" }, { id: "paris", label: "巴黎", type: "地点" },
    { id: "prize", label: "1935年诺贝尔化学奖", type: "奖项" }, { id: "work", label: "人工放射性的发现", type: "成果" },
  ],
  edges: [
    link("irene", "marie", "母亲"), link("irene", "pierre", "父亲"), link("irene", "fred", "配偶"), link("fred", "irene", "配偶"),
    link("marie", "lab", "工作于"), link("irene", "lab", "工作于"), link("fred", "lab", "工作于"), link("lab", "paris", "位于"),
    link("irene", "prize", "获得"), link("fred", "prize", "获得"), link("prize", "work", "表彰成果"), link("irene", "work", "共同完成"),
  ],
  truncated: false,
});
const overlap = (a: { left: number; top: number; right: number; bottom: number }, b: typeof a) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

describe("whole graph layout", () => {
  it("gives the same picture every time for the same graph", () => {
    const first = layoutGraph(sample()), second = layoutGraph(sample());
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it("keeps entities apart and inside the picture", () => {
    const { nodes } = layoutGraph(sample());
    for (const node of nodes) {
      expect(Number.isFinite(node.x + node.y)).toBe(true);
      expect(node.x).toBeGreaterThanOrEqual(node.r);
      expect(node.x).toBeLessThanOrEqual(GRAPH_WIDTH - node.r);
      expect(node.y).toBeGreaterThanOrEqual(node.r);
      expect(node.y).toBeLessThanOrEqual(GRAPH_HEIGHT - node.r);
    }
    for (const [i, a] of nodes.entries()) for (const b of nodes.slice(i + 1)) {
      expect(Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r).toBeGreaterThanOrEqual(11.5);
    }
    // 连接多的实体画得大一些。
    const size = (id: string) => nodes.find(node => node.id === id)!.r;
    expect(size("irene")).toBeGreaterThan(size("paris"));
  });

  it("writes every name where it covers neither another name nor another entity", () => {
    const { nodes } = layoutGraph(sample());
    const labels = nodes.map(node => nodeLabel(node).box);
    for (const [i, box] of labels.entries()) {
      for (const other of labels.slice(i + 1)) expect(overlap(box, other)).toBe(false);
      for (const node of nodes.filter(node => node !== nodes[i])) {
        expect(overlap(box, { left: node.x - node.r, top: node.y - node.r, right: node.x + node.r, bottom: node.y + node.r })).toBe(false);
      }
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(GRAPH_WIDTH);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(GRAPH_HEIGHT);
    }
  });

  it("starts and ends each relation at the edge of its two entities", () => {
    const { nodes, edges } = layoutGraph(sample());
    const at = new Map(nodes.map(node => [node.id, node]));
    for (const edge of edges) {
      const from = at.get(edge.source)!, to = at.get(edge.target)!;
      expect(Math.hypot(edge.x1 - from.x, edge.y1 - from.y)).toBeCloseTo(from.r + 1, 5);
      // 终点还要让出箭头的位置。
      expect(Math.hypot(edge.x2 - to.x, edge.y2 - to.y)).toBeCloseTo(to.r + 8, 5);
    }
    // 只有一条关系的一对实体画直线。
    expect(edges.find(edge => edge.relation === "位于")!.straight).toBe(true);
  });

  it("bends the relations between one pair apart so none hides another", () => {
    const { edges } = layoutGraph(sample());
    // irene 和 fred 互为配偶：方向相反的两条关系各弯向一侧。
    const both = edges.filter(edge => [edge.source, edge.target].includes("irene") && [edge.source, edge.target].includes("fred"));
    expect(both).toHaveLength(2);
    expect(both.every(edge => !edge.straight)).toBe(true);
    const side = (edge: typeof edges[number]) => Math.sign(edge.cy - (edge.y1 + edge.y2) / 2);
    expect(side(both[0])).not.toBe(side(both[1]));
    // 同一对实体之间三条关系：中间那条走直线，其余两条分居两侧。
    const three = layoutGraph({ nodes: sample().nodes.filter(node => ["irene", "lab"].includes(node.id)),
      edges: [link("irene", "lab", "工作于"), link("irene", "lab", "任职"), link("irene", "lab", "隶属")], truncated: false }).edges;
    expect(three.map(edge => edge.straight)).toEqual([true, false, false]);
  });

  it("puts relation names beside their own line without covering anything", () => {
    const { nodes, edges, labels } = layoutGraph(sample());
    expect(labels).toHaveLength(edges.length);
    for (const label of labels) {
      const half = textWidth(label.text, 11) / 2;
      const box = { left: label.x - half, top: label.y - 7, right: label.x + half, bottom: label.y + 7 };
      for (const other of labels) {
        if (other === label) continue;
        const otherHalf = textWidth(other.text, 11) / 2;
        expect(overlap(box, { left: other.x - otherHalf, top: other.y - 7, right: other.x + otherHalf, bottom: other.y + 7 })).toBe(false);
      }
      for (const node of nodes) {
        const nearX = Math.max(box.left, Math.min(node.x, box.right)), nearY = Math.max(box.top, Math.min(node.y, box.bottom));
        expect(Math.hypot(node.x - nearX, node.y - nearY)).toBeGreaterThanOrEqual(node.r);
      }
      // 名称挨着自己的线：到线上某个点的距离不超过一个字的高度再多一点。
      const edge = edges[label.edge];
      const distances = Array.from({ length: 21 }, (_, step) => edgePoint(edge, step / 20)).map(([x, y]) => Math.hypot(x - label.x, y - label.y));
      expect(Math.min(...distances)).toBeLessThanOrEqual(21);
    }
  });

  it("stops writing names when there are too many entities to read them", () => {
    const nodes = Array.from({ length: 80 }, (_, index) => ({ id: `n${index}`, label: `实体${index}`, type: "人物" }));
    const edges = Array.from({ length: 79 }, (_, index) => link(`n${index}`, `n${index + 1}`));
    const layout = layoutGraph({ nodes, edges, truncated: false });
    expect(layout.showNames).toBe(false);
    expect(layout.nodes.every(node => Number.isFinite(node.x + node.y))).toBe(true);
    // 关系太多时也不写关系名。
    const many = layoutGraph({ nodes: nodes.slice(0, 60), edges: Array.from({ length: 130 }, (_, index) => link(`n${index % 60}`, `n${(index + 1) % 60}`)), truncated: false });
    expect(many.labels).toEqual([]);
  });

  it("lines up entities without any relation along the bottom", () => {
    const nodes = [ { id: "a", label: "甲", type: "人物" }, { id: "b", label: "乙", type: "人物" },
      ...Array.from({ length: 7 }, (_, index) => ({ id: `alone${index}`, label: `孤立${index}`, type: "其他" })) ];
    const { nodes: laid } = layoutGraph({ nodes, edges: [link("a", "b")], truncated: false });
    const alone = laid.filter(node => node.id.startsWith("alone"));
    const linked = laid.filter(node => !node.id.startsWith("alone"));
    expect(alone.map(node => node.labelAt)).toEqual(alone.map(() => "right"));
    // 一行放不下，分两行；都在连着的实体的下面。
    expect(new Set(alone.map(node => Math.round(node.y))).size).toBe(2);
    expect(Math.min(...alone.map(node => node.y))).toBeGreaterThan(Math.max(...linked.map(node => node.y)));
    for (const node of alone) {
      const box = nodeLabel(node).box;
      expect(box.right).toBeLessThanOrEqual(GRAPH_WIDTH);
    }
  });

  it("drops relations whose entity is missing and copes with an empty graph", () => {
    const layout = layoutGraph({ nodes: sample().nodes.slice(0, 2), edges: [link("irene", "marie"), link("irene", "ghost"), link("ghost", "marie")], truncated: false });
    expect(layout.edges).toHaveLength(1);
    expect(layoutGraph({ nodes: [], edges: [], truncated: false })).toEqual({ nodes: [], edges: [], labels: [], showNames: true });
  });

  it("draws a relation from an entity to itself as a loop above it", () => {
    const { nodes, edges } = layoutGraph({ nodes: sample().nodes.slice(0, 3), edges: [link("irene", "marie"), link("irene", "irene", "别名")], truncated: false });
    const loop = edges.find(edge => edge.loop)!;
    const irene = nodes.find(node => node.id === "irene")!;
    expect(loop.straight).toBe(false);
    expect(loop.cy).toBeLessThan(irene.y - irene.r);
    // 自己指向自己的那条只算一次。
    expect(irene.degree).toBe(2);
  });
});

describe("helpers", () => {
  it("walks along a relation from its start to its end", () => {
    const { edges } = layoutGraph(sample());
    const straight = edges.find(edge => edge.straight)!;
    expect(edgePoint(straight, 0)).toEqual([straight.x1, straight.y1]);
    expect(edgePoint(straight, 1)).toEqual([straight.x2, straight.y2]);
    const halfway = edgePoint(straight, 0.5);
    expect(halfway[0]).toBeCloseTo((straight.x1 + straight.x2) / 2, 8);
    expect(halfway[1]).toBeCloseTo((straight.y1 + straight.y2) / 2, 8);
  });

  it("estimates Chinese wider than Latin", () => {
    expect(textWidth("关系", 11)).toBe(22);
    expect(textWidth("ab", 11)).toBeLessThan(textWidth("关系", 11));
  });

  it("gives each type its own colour in a stable order", () => {
    expect(typeColors({ 奖项: 1, 人物: 4, 机构: 1 })).toEqual(typeColors({ 机构: 1, 人物: 4, 奖项: 1 }));
    const colors = typeColors({ 奖项: 1, 人物: 4, 机构: 1 });
    expect(new Set(Object.values(colors)).size).toBe(3);
    // 数量多的排在前面，拿第一个颜色。
    expect(Object.keys(colors)[0]).toBe("人物");
    // 类型比调色板长时从头轮流用。
    const many = typeColors(Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`t${String(index).padStart(2, "0")}`, 1])));
    expect(many.t10).toBe(many.t00);
  });
});
