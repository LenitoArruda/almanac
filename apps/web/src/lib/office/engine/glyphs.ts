import { CanvasTexture, SRGBColorSpace } from "three";
import type { Appearance, FaceId, GlyphId } from "../appearance";
import { cssColor } from "../appearance";

/**
 * Canvas-drawn textures (glyph plates above the robots and the faces on their
 * visors). Procedural, so they carry no third-party asset (see CREDITS.md).
 */

function canvas(
  width: number,
  height: number,
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const el = document.createElement("canvas");
  el.width = width;
  el.height = height;
  const ctx = el.getContext("2d");
  if (!ctx) throw new Error("2D canvas is not available");
  return [el, ctx];
}

function texture(el: HTMLCanvasElement): CanvasTexture {
  const tex = new CanvasTexture(el);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Draws one glyph in white, centred on (64, 64), within about 34 px of it. */
function drawGlyph(ctx: CanvasRenderingContext2D, glyph: GlyphId): void {
  ctx.save();
  ctx.translate(64, 64);
  ctx.strokeStyle = "#ffffff";
  ctx.fillStyle = "#ffffff";
  ctx.lineWidth = 9;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const line = (...pts: number[]) => {
    ctx.beginPath();
    ctx.moveTo(pts[0] ?? 0, pts[1] ?? 0);
    for (let i = 2; i < pts.length; i += 2)
      ctx.lineTo(pts[i] ?? 0, pts[i + 1] ?? 0);
    ctx.stroke();
  };
  const dot = (x: number, y: number, r: number) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  switch (glyph) {
    case "zzz":
      ctx.font = "bold 46px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("Z", -12, 10);
      ctx.font = "bold 30px system-ui, sans-serif";
      ctx.fillText("z", 16, -12);
      break;
    case "ring":
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case "power":
      ctx.beginPath();
      ctx.arc(0, 4, 24, -Math.PI / 2 + 0.55, -Math.PI / 2 - 0.55 + Math.PI * 2);
      ctx.stroke();
      line(0, -30, 0, 0);
      break;
    case "list":
      line(-26, -18, -26, -18);
      line(-12, -18, 28, -18);
      line(-26, 0, -26, 0);
      line(-12, 0, 28, 0);
      line(-26, 18, -26, 18);
      line(-12, 18, 28, 18);
      break;
    case "hourglass":
      line(-20, -28, 20, -28);
      line(-20, 28, 20, 28);
      line(-16, -28, 16, 28);
      line(16, -28, -16, 28);
      break;
    case "cross":
      line(-22, -22, 22, 22);
      line(22, -22, -22, 22);
      break;
    case "eye":
      ctx.beginPath();
      ctx.moveTo(-34, 0);
      ctx.quadraticCurveTo(0, -34, 34, 0);
      ctx.quadraticCurveTo(0, 34, -34, 0);
      ctx.stroke();
      dot(0, 0, 10);
      break;
    case "dots":
      dot(-24, 0, 8);
      dot(0, 0, 8);
      dot(24, 0, 8);
      break;
    case "bolt":
      ctx.beginPath();
      ctx.moveTo(8, -34);
      ctx.lineTo(-20, 6);
      ctx.lineTo(0, 6);
      ctx.lineTo(-8, 34);
      ctx.lineTo(22, -8);
      ctx.lineTo(2, -8);
      ctx.closePath();
      ctx.fill();
      break;
    case "lens":
      ctx.beginPath();
      ctx.arc(-6, -6, 20, 0, Math.PI * 2);
      ctx.stroke();
      line(9, 9, 28, 28);
      break;
    case "loop":
      ctx.beginPath();
      ctx.arc(0, 0, 24, -0.4, Math.PI * 1.45);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(14, -34);
      ctx.lineTo(28, -10);
      ctx.lineTo(2, -12);
      ctx.closePath();
      ctx.fill();
      break;
    case "check":
      line(-26, 2, -8, 20, 28, -22);
      break;
    case "battery":
      ctx.strokeRect(-30, -16, 56, 32);
      ctx.fillRect(28, -7, 8, 14);
      dot(-18, 0, 5);
      break;
    case "alert":
      ctx.beginPath();
      ctx.moveTo(0, -32);
      ctx.lineTo(32, 26);
      ctx.lineTo(-32, 26);
      ctx.closePath();
      ctx.stroke();
      line(0, -8, 0, 8);
      dot(0, 18, 4);
      break;
    case "ban":
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.stroke();
      line(-18, 18, 18, -18);
      break;
  }
  ctx.restore();
}

const plateUrls = new Map<string, string>();

/**
 * The round plate above a robot (dark disc, coloured ring, white glyph) as an image
 * URL. It is drawn in the page, not in the 3D scene, so it stays crisp at any zoom
 * and is left out of the post-processing passes.
 */
export function glyphPlateUrl(appearance: Appearance): string {
  const cached = plateUrls.get(appearance.key);
  if (cached) return cached;
  const [el, ctx] = canvas(128, 128);
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fillStyle = cssColor(appearance.color);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(64, 64, 48, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(16, 20, 32, 0.92)";
  ctx.fill();
  drawGlyph(ctx, appearance.glyph);
  const url = el.toDataURL("image/png");
  plateUrls.set(appearance.key, url);
  return url;
}

function eye(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  shape: "round" | "line" | "arc" | "x" | "happy" | "droop",
): void {
  ctx.beginPath();
  switch (shape) {
    case "round":
      ctx.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "line":
      ctx.moveTo(x - w / 2, y);
      ctx.lineTo(x + w / 2, y);
      ctx.stroke();
      break;
    case "arc":
      ctx.arc(x, y - h / 4, w / 2, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      break;
    case "happy":
      ctx.arc(x, y + h / 4, w / 2, 1.15 * Math.PI, 1.85 * Math.PI);
      ctx.stroke();
      break;
    case "x":
      ctx.moveTo(x - w / 2, y - h / 2);
      ctx.lineTo(x + w / 2, y + h / 2);
      ctx.moveTo(x + w / 2, y - h / 2);
      ctx.lineTo(x - w / 2, y + h / 2);
      ctx.stroke();
      break;
    case "droop":
      ctx.ellipse(x, y + 4, w / 2, h / 3, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
  }
}

/** The visor of a robot: a dark glass panel with eyes (and a mouth) in the accent colour. */
export function makeFaceTexture(face: FaceId, color: number): CanvasTexture {
  const [el, ctx] = canvas(256, 128);
  const accent = cssColor(color);
  ctx.fillStyle = "#0b1020";
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = accent;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 11;
  ctx.lineCap = "round";
  ctx.shadowColor = accent;
  ctx.shadowBlur = 14;
  const L = 80;
  const R = 176;
  const Y = 58;
  switch (face) {
    case "closed":
      eye(ctx, L, Y + 6, 40, 20, "arc");
      eye(ctx, R, Y + 6, 40, 20, "arc");
      break;
    case "calm":
      eye(ctx, L, Y, 30, 40, "round");
      eye(ctx, R, Y, 30, 40, "round");
      break;
    case "open":
      eye(ctx, L, Y, 38, 50, "round");
      eye(ctx, R, Y, 38, 50, "round");
      break;
    case "focus":
      eye(ctx, L, Y, 44, 20, "round");
      eye(ctx, R, Y, 44, 20, "round");
      break;
    case "wait":
      eye(ctx, L, Y, 30, 44, "round");
      eye(ctx, R, Y, 30, 44, "round");
      ctx.beginPath();
      ctx.moveTo(108, 104);
      ctx.lineTo(148, 104);
      ctx.stroke();
      break;
    case "sad":
      eye(ctx, L, Y, 34, 30, "droop");
      eye(ctx, R, Y, 34, 30, "droop");
      ctx.beginPath();
      ctx.arc(128, 122, 22, 1.2 * Math.PI, 1.8 * Math.PI);
      ctx.stroke();
      break;
    case "wide":
      eye(ctx, L, Y, 50, 60, "round");
      eye(ctx, R, Y, 50, 60, "round");
      break;
    case "think":
      eye(ctx, L, Y, 34, 40, "round");
      eye(ctx, R, Y + 6, 34, 26, "round");
      break;
    case "happy":
      eye(ctx, L, Y, 44, 30, "happy");
      eye(ctx, R, Y, 44, 30, "happy");
      ctx.beginPath();
      ctx.arc(128, 90, 24, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.stroke();
      break;
    case "tired":
      eye(ctx, L, Y + 6, 40, 14, "round");
      eye(ctx, R, Y + 6, 40, 14, "round");
      break;
    case "x":
      eye(ctx, L, Y, 36, 36, "x");
      eye(ctx, R, Y, 36, 36, "x");
      break;
    case "stern":
      eye(ctx, L, Y, 46, 16, "line");
      eye(ctx, R, Y, 46, 16, "line");
      ctx.beginPath();
      ctx.moveTo(100, 104);
      ctx.lineTo(156, 104);
      ctx.stroke();
      break;
  }
  return texture(el);
}

/** A subtle wood-plank floor, drawn once. */
export function makeFloorTexture(dark: boolean): CanvasTexture {
  const [el, ctx] = canvas(512, 512);
  const base = dark ? [58, 62, 74] : [198, 176, 146];
  const planks = 8;
  const h = 512 / planks;
  for (let i = 0; i < planks; i += 1) {
    const jitter = ((i * 37) % 11) - 5;
    ctx.fillStyle = `rgb(${base.map((c) => c + jitter * (dark ? 1.2 : 2.2)).join(",")})`;
    ctx.fillRect(0, i * h, 512, h);
    const joint = (i * 173) % 512;
    ctx.fillStyle = "rgba(0,0,0,0.16)";
    ctx.fillRect(joint, i * h, 2, h);
    ctx.fillRect(0, i * h, 512, 2);
    for (let g = 0; g < 10; g += 1) {
      ctx.fillStyle = `rgba(0,0,0,${0.015 + ((i * 7 + g * 13) % 5) * 0.006})`;
      ctx.fillRect(0, i * h + 4 + ((g * 19) % (h - 8)), 512, 1.5);
    }
  }
  const tex = texture(el);
  return tex;
}
