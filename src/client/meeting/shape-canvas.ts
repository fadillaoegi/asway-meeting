import type { AnnotationShape } from "@/contracts";

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Lebar acuan ketebalan garis dan ukuran huruf; sama dengan viewBox di AnnotationLayer. */
export const SHAPE_WIDTH = 1000;

/** Menggambar anotasi ke kanvas, untuk rekaman dan menyimpan whiteboard. */
export function drawShapes(
  context: Context,
  shapes: readonly AnnotationShape[],
  box: { x: number; y: number; width: number; height: number },
) {
  const scale = box.width / SHAPE_WIDTH;
  context.save();
  context.translate(box.x, box.y);
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const shape of shapes) {
    const points = shape.points.map(([x, y]) => [x * box.width, y * box.height] as const);
    const [x1, y1] = points[0];
    const [x2, y2] = points.at(-1)!;
    context.strokeStyle = shape.color;
    context.fillStyle = shape.color;
    context.lineWidth = shape.width * scale;
    context.globalAlpha = shape.tool === "highlighter" ? 0.4 : 1;
    context.beginPath();
    switch (shape.tool) {
      case "pen":
      case "highlighter":
      case "line":
        for (const [x, y] of points) context.lineTo(x, y);
        break;
      case "arrow": {
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const wing = (offset: number) =>
          [x2 - 18 * scale * Math.cos(angle + offset), y2 - 18 * scale * Math.sin(angle + offset)] as const;
        context.moveTo(x1, y1);
        context.lineTo(x2, y2);
        context.moveTo(...wing(0.5));
        context.lineTo(x2, y2);
        context.lineTo(...wing(-0.5));
        break;
      }
      case "rect":
        context.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
        break;
      case "ellipse":
        context.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, 7);
        break;
      case "text":
        context.font = `600 ${26 * scale}px sans-serif`;
        context.textBaseline = "middle";
        context.fillText(shape.text ?? "", x1, y1);
        break;
    }
    if (shape.tool !== "text") context.stroke();
  }
  context.restore();
}

export async function whiteboardImage(shapes: readonly AnnotationShape[]): Promise<Blob> {
  const canvas = new OffscreenCanvas(1920, 1080);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  drawShapes(context, shapes, { x: 0, y: 0, width: canvas.width, height: canvas.height });
  return canvas.convertToBlob({ type: "image/png" });
}
