import { msg } from "@/client/i18n";

export type AvatarKind = "cat" | "fox" | "panda" | "robot";

export const AVATARS: Record<AvatarKind, string> = {
  cat: msg("Kucing"),
  fox: msg("Rubah"),
  panda: "Panda",
  robot: "Robot",
};

/** Letak kepala dan ekspresi; ukuran relatif terhadap tinggi gambar, sudut dalam radian. */
export interface Pose {
  x: number;
  y: number;
  /** Tinggi wajah. */
  size: number;
  roll: number;
  /** -1..1: menoleh ke kiri/kanan gambar, dan mendongak/menunduk. */
  yaw: number;
  pitch: number;
  /** 0..1 */
  blinkLeft: number;
  blinkRight: number;
  mouth: number;
  smile: number;
  brow: number;
}

export const IDLE_POSE: Pose = {
  x: 0.5,
  y: 0.46,
  size: 0.42,
  roll: 0,
  yaw: 0,
  pitch: 0,
  blinkLeft: 0,
  blinkRight: 0,
  mouth: 0,
  smile: 0.4,
  brow: 0,
};

/** Bergerak sebagian menuju pose tujuan, supaya gerakan tidak bergetar. */
export function easePose(from: Pose, to: Pose, amount: number): Pose {
  return Object.fromEntries(
    (Object.keys(from) as (keyof Pose)[]).map((key) => [key, from[key] + (to[key] - from[key]) * amount]),
  ) as unknown as Pose;
}

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

interface Look {
  backdrop: [string, string];
  body: string;
  fur: string;
  muzzle: string;
  accent: string;
  ears(context: Context): void;
  markings?(context: Context): void;
}

const INK = "#20262b";

function shape(context: Context, color: string, build: () => void) {
  context.fillStyle = color;
  context.beginPath();
  build();
  context.fill();
}

function oval(context: Context, color: string, x: number, y: number, rx: number, ry: number, tilt = 0) {
  shape(context, color, () => context.ellipse(x, y, rx, ry, tilt, 0, Math.PI * 2));
}

/** Telinga runcing; `side` -1 untuk kiri gambar, 1 untuk kanan. */
function pointedEar(context: Context, side: number, outer: string, inner: string, height: number) {
  const triangle = (color: string, inset: number) =>
    shape(context, color, () => {
      context.moveTo(side * (0.92 - inset), -0.3 - inset);
      context.quadraticCurveTo(side * (0.98 - inset * 0.6), -height + inset, side * 0.74, -height + inset);
      context.quadraticCurveTo(side * (0.4 + inset), -1 + inset * 0.4, side * (0.22 + inset), -0.82);
    });
  triangle(outer, 0);
  triangle(inner, 0.14);
}

const LOOKS: Record<AvatarKind, Look> = {
  cat: {
    backdrop: ["#ffe3c2", "#f2b98a"],
    body: "#5c6b7a",
    fur: "#8796a5",
    muzzle: "#eef2f5",
    accent: "#e58a8f",
    ears: (c) => [-1, 1].forEach((side) => pointedEar(c, side, "#8796a5", "#e9b3b0", 1.42)),
    markings: (c) => {
      for (const x of [-0.2, 0, 0.2]) oval(c, "#5c6b7a", x, -0.78 + Math.abs(x) * 0.3, 0.045, 0.17);
      c.strokeStyle = "#eef2f5";
      c.lineWidth = 0.025;
      for (const side of [-1, 1]) {
        for (const lift of [-0.06, 0.06]) {
          c.beginPath();
          c.moveTo(side * 0.5, 0.36 + lift);
          c.lineTo(side * 1.12, 0.3 + lift * 3);
          c.stroke();
        }
      }
    },
  },
  fox: {
    backdrop: ["#cfeae0", "#7fc4ae"],
    body: "#b4552a",
    fur: "#e2763a",
    muzzle: "#fff4e8",
    accent: INK,
    ears: (c) => [-1, 1].forEach((side) => pointedEar(c, side, "#e2763a", "#3a2620", 1.6)),
    markings: (c) => [-1, 1].forEach((side) => oval(c, "#fff4e8", side * 0.62, 0.3, 0.34, 0.42, side * 0.5)),
  },
  panda: {
    backdrop: ["#dff0c8", "#9cc77a"],
    body: INK,
    fur: "#fbfaf5",
    muzzle: "#ffffff",
    accent: INK,
    ears: (c) => [-1, 1].forEach((side) => oval(c, INK, side * 0.72, -0.8, 0.32, 0.32)),
    markings: (c) => [-1, 1].forEach((side) => oval(c, INK, side * 0.42, -0.08, 0.25, 0.31, side * 0.5)),
  },
  robot: {
    backdrop: ["#d5e3f7", "#8fb0dc"],
    body: "#3f5673",
    fur: "#dfe7ef",
    muzzle: "#dfe7ef",
    accent: "#0b7a6b",
    ears: (c) => {
      shape(c, "#3f5673", () => c.roundRect(-0.04, -1.42, 0.08, 0.5, 0.04));
      oval(c, "#f2a33a", 0, -1.44, 0.12, 0.12);
      for (const side of [-1, 1]) {
        shape(c, "#3f5673", () => c.roundRect(side > 0 ? 0.88 : -1.12, -0.28, 0.24, 0.56, 0.1));
      }
    },
  },
};

/** `picture` menggantikan latar bawaan avatar dan memenuhi seluruh gambar. */
export function drawAvatar(
  context: Context,
  kind: AvatarKind,
  pose: Pose,
  width: number,
  height: number,
  picture?: { source: CanvasImageSource; width: number; height: number } | null,
) {
  const look = LOOKS[kind];
  const isRobot = kind === "robot";
  context.save();
  const backdrop = context.createLinearGradient(0, 0, 0, height);
  backdrop.addColorStop(0, look.backdrop[0]);
  backdrop.addColorStop(1, look.backdrop[1]);
  context.fillStyle = backdrop;
  context.fillRect(0, 0, width, height);
  if (picture) {
    const scale = Math.max(width / picture.width, height / picture.height);
    const [w, h] = [picture.width * scale, picture.height * scale];
    context.drawImage(picture.source, (width - w) / 2, (height - h) / 2, w, h);
  }

  // Selanjutnya satu satuan = setengah tinggi kepala, dan titik nol di tengah kepala.
  const unit = pose.size * height * 0.52;
  // Turun secukupnya supaya telinga tidak keluar dari gambar.
  context.translate(pose.x * width, Math.max(pose.y * height, unit * 1.68));
  context.scale(unit, unit);
  oval(context, look.body, -pose.roll * 0.4, 2.35, 1.35, 1.5);
  oval(context, look.muzzle, -pose.roll * 0.3, 2.3, 0.6, 1.1);
  context.rotate(pose.roll);

  look.ears(context);
  if (isRobot) shape(context, look.fur, () => context.roundRect(-0.96, -0.92, 1.92, 1.84, 0.42));
  else oval(context, look.fur, 0, 0, 1.05, 0.96);

  // Bagian wajah bergeser saat menoleh, sehingga kepala terasa bervolume.
  context.translate(pose.yaw * 0.3, pose.pitch * 0.22);
  if (isRobot) shape(context, "#17324a", () => context.roundRect(-0.76, -0.44, 1.52, 0.78, 0.26));
  look.markings?.(context);
  if (!isRobot) oval(context, look.muzzle, 0, 0.42, 0.42, 0.32);

  const eye = isRobot ? "#6fe3cf" : kind === "panda" ? "#ffffff" : INK;
  for (const [side, blink] of [
    [-1, pose.blinkLeft],
    [1, pose.blinkRight],
  ]) {
    const open = Math.max(0.1, 1 - blink);
    oval(context, eye, side * 0.4, -0.08, 0.13, 0.17 * open);
    if (!isRobot && open > 0.4) {
      oval(context, kind === "panda" ? INK : "#ffffff", side * 0.4 + 0.04, -0.13, 0.045, 0.05);
    }
    context.strokeStyle = kind === "panda" ? "#c9c6bb" : INK;
    context.lineWidth = 0.05;
    context.lineCap = "round";
    if (pose.brow > 0.15) {
      const lift = -0.5 - pose.brow * 0.14;
      context.beginPath();
      context.moveTo(side * 0.27, lift);
      context.quadraticCurveTo(side * 0.42, lift - 0.08, side * 0.56, lift + 0.03);
      context.stroke();
    }
  }
  if (!isRobot) oval(context, look.accent, 0, 0.27, 0.12, 0.08);

  const half = 0.17 + pose.smile * 0.13;
  const corner = 0.5 - pose.smile * 0.06 + (isRobot ? 0.08 : 0);
  const drop = 0.05 + pose.smile * 0.1;
  context.beginPath();
  context.moveTo(-half, corner);
  context.quadraticCurveTo(0, corner + drop, half, corner);
  if (pose.mouth > 0.08) {
    context.quadraticCurveTo(0, corner + drop + pose.mouth * 0.75, -half, corner);
    context.fillStyle = "#7c2f3a";
    context.fill();
  }
  context.strokeStyle = INK;
  context.lineWidth = 0.045;
  context.stroke();
  context.restore();
}
