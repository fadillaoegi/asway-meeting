"use client";

import {
  ArrowUpRight,
  Circle,
  Eraser,
  Highlighter,
  Minus,
  MousePointer2,
  Pencil,
  Square,
  Trash2,
  Type,
} from "lucide-react";
import { type PointerEvent, type ReactNode, useState } from "react";
import type { AnnotationShape, AnnotationTool } from "@/contracts";
import { msg, t, translate } from "@/client/i18n";
import { cx, MenuItem, Popover } from "@/client/ui";
import { useController, useMe, useMeeting } from "./context";
import { SHAPE_WIDTH as WIDTH } from "./shape-canvas";

export type ActiveTool = AnnotationTool | "cursor" | "eraser";

const TOOLS: { tool: ActiveTool; label: string; icon: ReactNode }[] = [
  { tool: "cursor", label: msg("Kursor"), icon: <MousePointer2 /> },
  { tool: "pen", label: msg("Pena"), icon: <Pencil /> },
  { tool: "highlighter", label: msg("Stabilo"), icon: <Highlighter /> },
  { tool: "line", label: msg("Garis"), icon: <Minus /> },
  { tool: "arrow", label: msg("Panah"), icon: <ArrowUpRight /> },
  { tool: "rect", label: msg("Kotak"), icon: <Square /> },
  { tool: "ellipse", label: msg("Elips"), icon: <Circle /> },
  { tool: "text", label: msg("Teks"), icon: <Type /> },
  { tool: "eraser", label: msg("Penghapus"), icon: <Eraser /> },
];
const COLORS = ["#e5383b", "#ffb703", "#38b000", "#1f7ae0", "#ffffff", "#111111"];
const FREEHAND = new Set<ActiveTool>(["pen", "highlighter"]);

export function AnnotationToolbar({
  sharerId,
  tool,
  color,
  onTool,
  onColor,
}: {
  sharerId: string;
  tool: ActiveTool;
  color: string;
  onTool(tool: ActiveTool): void;
  onColor(color: string): void;
}) {
  const controller = useController();
  const me = useMe();
  const clear = (scope: "all" | "mine") =>
    void controller.send({ name: "annotate_clear", sharerId, scope });
  return (
    <div role="toolbar" aria-label={t("Anotasi")} className="flex items-center gap-1 rounded-xl bg-raised p-1 shadow-xl">
      {TOOLS.map(({ tool: id, label, icon }) => (
        <button
          key={id}
          type="button"
          title={translate(label)}
          aria-label={translate(label)}
          aria-pressed={tool === id}
          onClick={() => onTool(id)}
          className={cx("rounded-lg p-2 [&_svg]:size-4", tool === id ? "bg-brand" : "hover:bg-white/10")}
        >
          {icon}
        </button>
      ))}
      <span className="mx-1 flex gap-1">
        {COLORS.map((value) => (
          <button
            key={value}
            type="button"
            aria-label={t("Warna {color}", { color: value })}
            aria-pressed={color === value}
            onClick={() => onColor(value)}
            style={{ backgroundColor: value }}
            className={cx("size-5 rounded-full border-2", color === value ? "border-speaking" : "border-edge")}
          />
        ))}
      </span>
      <Popover
        align="end"
        trigger={(props) => (
          <button type="button" {...props} title={t("Hapus||gambar")} aria-label={t("Hapus anotasi")} className="rounded-lg p-2 hover:bg-white/10">
            <Trash2 className="size-4" />
          </button>
        )}
      >
        {(close) => (
          <>
            <MenuItem onClick={() => (close(), clear("mine"))}>{t("Hapus gambar saya")}</MenuItem>
            {(me.isPrivileged || me.id === sharerId) && (
              <MenuItem onClick={() => (close(), clear("all"))}>{t("Hapus semua")}</MenuItem>
            )}
          </>
        )}
      </Popover>
    </div>
  );
}

/** Koordinat disimpan 0..1 sehingga gambar jatuh di tempat yang sama pada semua ukuran layar. */
export function AnnotationLayer({
  sharerId,
  aspect,
  tool,
  color,
}: {
  sharerId: string;
  aspect: number;
  tool: ActiveTool;
  color: string;
}) {
  const controller = useController();
  const shapes = useMeeting((s) => s.annotations[sharerId]);
  const [draft, setDraft] = useState<Omit<AnnotationShape, "authorId"> | null>(null);
  const [typing, setTyping] = useState<[number, number] | null>(null);
  const height = WIDTH / aspect;
  const drawing = tool !== "cursor";

  const pointAt = (event: PointerEvent<SVGSVGElement>): [number, number] => {
    const box = event.currentTarget.getBoundingClientRect();
    return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height];
  };
  const submit = (shape: Omit<AnnotationShape, "authorId">) =>
    void controller.send({ name: "annotate", sharerId, shape });

  function start(event: PointerEvent<SVGSVGElement>) {
    if (!drawing || tool === "eraser") return;
    const point = pointAt(event);
    if (tool === "text") {
      event.preventDefault();
      setTyping(point);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    setDraft({
      id: crypto.randomUUID(),
      tool,
      color,
      width: tool === "highlighter" ? 18 : 4,
      points: [point, point],
    });
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    if (!draft) return;
    const point = pointAt(event);
    setDraft({
      ...draft,
      points:
        FREEHAND.has(draft.tool) && draft.points.length < 1900
          ? [...draft.points, point]
          : [draft.points[0], point],
    });
  }

  function finish() {
    if (draft) submit(draft);
    setDraft(null);
  }

  return (
    <div className="absolute inset-0">
      <svg
        data-testid="annotations"
        viewBox={`0 0 ${WIDTH} ${height}`}
        className={cx("absolute inset-0 size-full touch-none", drawing ? "cursor-crosshair" : "pointer-events-none")}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={() => setDraft(null)}
      >
        {shapes?.map((shape) => (
          <g
            key={shape.id}
            className={cx(tool === "eraser" && "cursor-pointer hover:opacity-40")}
            onPointerDown={() => {
              if (tool === "eraser") {
                void controller.send({ name: "annotate_clear", sharerId, scope: { id: shape.id } });
              }
            }}
          >
            <Shape shape={shape} height={height} />
          </g>
        ))}
        {draft && <Shape shape={draft} height={height} />}
      </svg>
      {typing && (
        <input
          autoFocus
          aria-label={t("Teks anotasi")}
          maxLength={300}
          style={{ left: `${typing[0] * 100}%`, top: `${typing[1] * 100}%`, color }}
          className="absolute min-w-40 -translate-y-1/2 rounded border border-current bg-black/40 px-1 text-lg"
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") setTyping(null);
          }}
          onBlur={(event) => {
            const text = event.currentTarget.value.trim();
            if (text) {
              submit({ id: crypto.randomUUID(), tool: "text", color, width: 4, points: [typing], text });
            }
            setTyping(null);
          }}
        />
      )}
    </div>
  );
}

function Shape({ shape, height }: { shape: Omit<AnnotationShape, "authorId">; height: number }) {
  const points = shape.points.map(([x, y]) => [x * WIDTH, y * height] as const);
  const [x1, y1] = points[0];
  const [x2, y2] = points.at(-1)!;
  const stroke = {
    stroke: shape.color,
    strokeWidth: shape.width,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    fill: "none",
  } as const;
  switch (shape.tool) {
    case "pen":
    case "highlighter":
      return (
        <polyline
          points={points.map((p) => p.join(",")).join(" ")}
          {...stroke}
          opacity={shape.tool === "highlighter" ? 0.4 : 1}
        />
      );
    case "line":
      return <line x1={x1} y1={y1} x2={x2} y2={y2} {...stroke} />;
    case "arrow": {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const wing = (offset: number) =>
        `${x2 - 18 * Math.cos(angle + offset)},${y2 - 18 * Math.sin(angle + offset)}`;
      return (
        <g {...stroke}>
          <line x1={x1} y1={y1} x2={x2} y2={y2} />
          <polyline points={`${wing(0.5)} ${x2},${y2} ${wing(-0.5)}`} />
        </g>
      );
    }
    case "rect":
      return (
        <rect
          x={Math.min(x1, x2)}
          y={Math.min(y1, y2)}
          width={Math.abs(x2 - x1)}
          height={Math.abs(y2 - y1)}
          {...stroke}
        />
      );
    case "ellipse":
      return (
        <ellipse
          cx={(x1 + x2) / 2}
          cy={(y1 + y2) / 2}
          rx={Math.abs(x2 - x1) / 2}
          ry={Math.abs(y2 - y1) / 2}
          {...stroke}
        />
      );
    case "text":
      return (
        <text x={x1} y={y1} fill={shape.color} fontSize={26} fontWeight={600} dominantBaseline="middle">
          {shape.text}
        </text>
      );
  }
}
