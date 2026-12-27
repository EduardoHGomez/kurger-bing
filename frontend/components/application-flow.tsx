"use client";
import { useMemo, useState } from "react";
import {
  SankeyChart,
  type SankeyData,
  SankeyLink,
  SankeyNode,
  type SankeyNodeDatum,
  SankeyTooltip,
} from "@/components/charts/sankey";
import { TooltipContent } from "@/components/charts/tooltip/tooltip-content";
import { Application } from "@/lib/api";
import { cityColor } from "@/lib/cities";
import { cn } from "@/lib/utils";
import { Result, resultKeys, resultOf, results } from "@/lib/results";

type Cities = Record<string, number>;
type Step = { name: string; color: string; quiet?: boolean; sourceLinks: { target: Step }[] };
const start = "Applications";
// Olive, then blue and mist, then the colours of the results.
const startColor = "hsl(138.4 9.1% 37%)";
const stages: Record<string, string> = {
  Interviewed: "#3b82f6",
  "Call unfinished": "#667f83",
};
const interviewed: Result[] = ["qualified", "unqualified", "needs_review"];
const order = [...interviewed, ...resultKeys.filter((k) => !interviewed.includes(k))];

// How far the call got. People without a finished call go straight to their result.
function stageOf(app: Application, result: Result) {
  if (!app.calls || result === "submitted" || result === "in_progress") return "To " + result;
  return result === "incomplete" ? "Call unfinished" : "Interviewed";
}

// All applications, then how far the call got, then the result.
function flowOf(apps: Application[]) {
  const people = apps.flatMap((app) => {
    const result = resultOf(app);
    return result ? [{ result, stage: stageOf(app, result), city: app.details.city }] : [];
  });
  // Everything goes in from top to bottom, so live updates don't move it.
  people.sort((a, b) => order.indexOf(a.result) - order.indexOf(b.result));
  const data: SankeyData = { nodes: [], links: [] };
  const add = (node: SankeyNodeDatum, city: string) => {
    let i = data.nodes.findIndex((n) => n.name === node.name);
    if (i < 0) i = data.nodes.push({ ...node, cities: {} }) - 1;
    count(data.nodes[i], city);
    return i;
  };
  const count = (item: Record<string, unknown>, city: string) => {
    const cities = item.cities as Cities;
    cities[city] = (cities[city] || 0) + 1;
  };
  for (const { result, stage, city } of people) {
    const place = String(city || "No city yet");
    const { label, color } = results[result];
    const path = [
      add({ name: start, color: startColor, category: "source" }, place),
      add(
        { name: stage, color: stages[stage] || color, category: "landing", quiet: !stages[stage] },
        place,
      ),
      add({ name: label, color, category: "outcome", result }, place),
    ];
    for (const i of [0, 1]) {
      const [source, target] = [path[i], path[i + 1]];
      let link = data.links.find((l) => l.source === source && l.target === target);
      if (!link) data.links.push((link = { source, target, value: 0, cities: {} }));
      link.value++;
      count(link, place);
    }
  }
  return { data, total: people.length };
}

export function ApplicationFlow({
  apps,
  selected = "all",
  onSelect,
  className,
}: {
  apps: Application[];
  selected?: string;
  onSelect: (status: string) => void;
  className?: string;
}) {
  const { data, total } = useMemo(() => flowOf(apps), [apps]);
  const [hovered, setHovered] = useState<number | null>(null);
  const chosen = data.nodes.findIndex((n) => n.result === selected);
  const toggle = (index: number) => {
    const result = data.nodes[index]?.result as Result | undefined;
    if (result) onSelect(selected === result ? "all" : result);
  };
  const colorOf = (n: SankeyNodeDatum) => String(n.color);
  const details = (title: string, value: number, cities: unknown) => (
    <TooltipContent
      title={`${title}: ${value} (${Math.round((value / total) * 100)}%)`}
      rows={Object.entries(cities as Cities)
        .sort((a, b) => b[1] - a[1])
        .map(([label, n]) => ({ color: cityColor(label), label, value: n }))}
    />
  );
  if (!total) return <div className={className} />;
  return (
    <div className="h-full overflow-x-auto">
      <SankeyChart
        accessibility={{ label: "Application status", valueLabel: "Applications" }}
        aspectRatio="auto"
        className={cn("min-w-xl", className)}
        data={data}
        hoveredNodeIndex={hovered ?? (chosen < 0 ? null : chosen)}
        margin={{ top: 6, right: 100, bottom: 14, left: 92 }}
        nodePadding={34}
        onNodeHoverChange={setHovered}
      >
        <SankeyLink getNodeColor={colorOf} onLinkClick={(i) => toggle(data.links[i].target)} />
        <SankeyNode
          getNodeColor={colorOf}
          onNodeClick={toggle}
          valueLabel={(n, name) =>
            name === start ? "in total" : n === 1 ? "application" : "applications"
          }
        />
        <SankeyTooltip
          nodeContent={({ node }) => details(node.name, node.value ?? 0, node.cities)}
          linkContent={({ link }) => {
            // A quiet step has no name of its own, so its result speaks for it.
            let to = link.target as unknown as Step;
            if (to.quiet) to = to.sourceLinks[0].target;
            return details(to.name, link.value, link.cities);
          }}
        />
      </SankeyChart>
    </div>
  );
}
