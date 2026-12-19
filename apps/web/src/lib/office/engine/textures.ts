import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three";

/**
 * Procedural textures for the office (spec 031): floors per zone, rugs, the sky
 * in the windows, the contents of the screens, the zone signs, the pictures and
 * the boards. All drawn on small canvases, so they carry no downloaded file. A
 * browser (or a test) without a 2D canvas gets `null` and the material simply
 * has no map, which keeps the scene working.
 */

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

function make(
  w: number,
  h: number,
  draw: Draw,
  options: { repeat?: boolean; anisotropy?: number } = {},
): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  const ctx = el.getContext("2d");
  if (!ctx) return null;
  draw(ctx, w, h);
  const tex = new CanvasTexture(el);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = options.anisotropy ?? 4;
  if (options.repeat) tex.wrapS = tex.wrapT = RepeatWrapping;
  return tex;
}

/** Small deterministic random generator, so every build draws the same pictures. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;

/** Woven carpet: a flat colour with fine noise and a darker border drawn by the rug itself. */
export function carpetTexture(
  base: number,
  options: { border?: number; tile?: boolean } = {},
): CanvasTexture | null {
  return make(
    256,
    256,
    (ctx, w, h) => {
      const rand = rng(base);
      ctx.fillStyle = hex(base);
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i += 1) {
        const shade = rand() > 0.5 ? 255 : 0;
        ctx.fillStyle = `rgba(${shade},${shade},${shade},${0.03 + rand() * 0.05})`;
        ctx.fillRect(rand() * w, rand() * h, 2, 2);
      }
      if (options.tile) {
        ctx.strokeStyle = "rgba(0,0,0,0.16)";
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, w - 2, h - 2);
      }
      if (options.border !== undefined) {
        ctx.strokeStyle = hex(options.border);
        ctx.lineWidth = 10;
        ctx.strokeRect(14, 14, w - 28, h - 28);
        ctx.lineWidth = 3;
        ctx.strokeRect(30, 30, w - 60, h - 60);
      }
    },
    { repeat: true },
  );
}

/** Pantry floor: pale tiles with grout. */
export function tileTexture(dark: number, light: number): CanvasTexture | null {
  return make(
    256,
    256,
    (ctx, w, h) => {
      const n = 4;
      const size = w / n;
      for (let y = 0; y < n; y += 1) {
        for (let x = 0; x < n; x += 1) {
          ctx.fillStyle = hex((x + y) % 2 === 0 ? light : dark);
          ctx.fillRect(x * size, y * size, size, size);
        }
      }
      ctx.strokeStyle = "rgba(0,0,0,0.22)";
      ctx.lineWidth = 2;
      for (let i = 0; i <= n; i += 1) {
        ctx.beginPath();
        ctx.moveTo(i * size, 0);
        ctx.lineTo(i * size, h);
        ctx.moveTo(0, i * size);
        ctx.lineTo(w, i * size);
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect(0, 0, w, h / 2);
    },
    { repeat: true },
  );
}

/** Tools station floor: dark steel plates with rivets. */
export function plateTexture(): CanvasTexture | null {
  return make(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#4b525f";
      ctx.fillRect(0, 0, w, h);
      const rand = rng(7);
      for (let i = 0; i < 900; i += 1) {
        ctx.fillStyle = `rgba(255,255,255,${rand() * 0.05})`;
        ctx.fillRect(rand() * w, rand() * h, 3, 1);
      }
      ctx.strokeStyle = "rgba(0,0,0,0.4)";
      ctx.lineWidth = 3;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      for (const [x, y] of [
        [14, 14],
        [w - 14, 14],
        [14, h - 14],
        [w - 14, h - 14],
      ] as const) {
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    { repeat: true },
  );
}

/** The sky behind the windows: daylight with soft clouds, or a night with a moon. */
export function skyTexture(dark: boolean): CanvasTexture | null {
  return make(
    512,
    256,
    (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      if (dark) {
        grad.addColorStop(0, "#0b1230");
        grad.addColorStop(1, "#2a3a74");
      } else {
        grad.addColorStop(0, "#7fb8f0");
        grad.addColorStop(1, "#e3f1ff");
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      const rand = rng(dark ? 11 : 5);
      if (dark) {
        for (let i = 0; i < 70; i += 1) {
          ctx.fillStyle = `rgba(255,255,255,${0.35 + rand() * 0.5})`;
          const s = rand() > 0.9 ? 2.5 : 1.3;
          ctx.fillRect(rand() * w, rand() * h * 0.8, s, s);
        }
        ctx.fillStyle = "#f4f1dc";
        ctx.beginPath();
        ctx.arc(w * 0.78, h * 0.3, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,230,0.12)";
        ctx.beginPath();
        ctx.arc(w * 0.78, h * 0.3, 46, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = "rgba(255,255,255,0.8)";
        for (let c = 0; c < 6; c += 1) {
          const cx = rand() * w;
          const cy = h * (0.25 + rand() * 0.5);
          for (let k = 0; k < 5; k += 1) {
            ctx.beginPath();
            ctx.ellipse(
              cx + k * 18 - 36,
              cy + (k % 2) * 6,
              26 + rand() * 12,
              11 + rand() * 5,
              0,
              0,
              Math.PI * 2,
            );
            ctx.fill();
          }
        }
        ctx.fillStyle = "rgba(255,244,200,0.9)";
        ctx.beginPath();
        ctx.arc(w * 0.2, h * 0.22, 20, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    { anisotropy: 2 },
  );
}

/**
 * What a screen shows, in white on black: the state colour of the agent tints it
 * (the material's emissive colour multiplies the map). Four variants, so
 * neighbouring desks differ. Tall, so it can scroll.
 */
export function screenTexture(variant: number): CanvasTexture | null {
  return make(
    256,
    256,
    (ctx, w, h) => {
      const rand = rng(variant * 977 + 3);
      ctx.fillStyle = "#0a0d14";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#ffffff";
      switch (variant % 4) {
        case 0: // code
          for (let y = 8; y < h - 8; y += 12) {
            const indent = Math.floor(rand() * 4) * 14;
            ctx.globalAlpha = 0.55 + rand() * 0.4;
            ctx.fillRect(14 + indent, y, 30 + rand() * (w - 70 - indent), 5);
          }
          break;
        case 1: // chart
          ctx.globalAlpha = 0.9;
          for (let i = 0; i < 9; i += 1) {
            const bh = 30 + rand() * 120;
            ctx.fillRect(18 + i * 26, 190 - bh, 16, bh);
          }
          ctx.globalAlpha = 0.5;
          ctx.fillRect(10, 194, w - 20, 3);
          ctx.fillRect(10, 20, 3, 176);
          ctx.fillRect(18, 214, 120, 5);
          ctx.fillRect(18, 228, 80, 5);
          break;
        case 2: // document
          ctx.globalAlpha = 0.9;
          ctx.fillRect(14, 12, 130, 9);
          ctx.globalAlpha = 0.5;
          for (let y = 34; y < h - 10; y += 11) {
            ctx.fillRect(14, y, w - 28 - (rand() > 0.7 ? 60 : 0), 4);
          }
          break;
        default: // terminal
          for (let y = 10; y < h - 8; y += 13) {
            ctx.globalAlpha = 0.9;
            ctx.fillRect(12, y, 8, 5);
            ctx.globalAlpha = 0.5 + rand() * 0.4;
            ctx.fillRect(26, y, 20 + rand() * (w - 70), 5);
          }
      }
      ctx.globalAlpha = 1;
    },
    { repeat: true, anisotropy: 2 },
  );
}

/** A plate with a word on it, for the zone signs on the wall. */
export function signTexture(text: string, color: number): CanvasTexture | null {
  return make(512, 128, (ctx, w, h) => {
    ctx.fillStyle = "#2b3040";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = hex(color);
    ctx.fillRect(0, 0, 18, h);
    ctx.fillStyle = "#f4f1ea";
    ctx.font = "bold 62px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, w / 2 + 8, h / 2 + 3);
  });
}

/**
 * What the television of the game room shows (spec 036): a retro game, drawn as
 * blocks on a night sky. It tiles vertically, so the ambient system can scroll it
 * slowly; with reduced motion it stays as drawn.
 */
export function gameScreenTexture(): CanvasTexture | null {
  return make(
    256,
    256,
    (ctx, w, h) => {
      const rand = rng(2077);
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, "#1a1f5c");
      sky.addColorStop(1, "#2b3a8f");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#ffffff";
      for (let i = 0; i < 46; i += 1) {
        ctx.globalAlpha = 0.4 + rand() * 0.6;
        ctx.fillRect(Math.floor(rand() * w), Math.floor(rand() * h), 2, 2);
      }
      ctx.globalAlpha = 1;
      const colors = ["#ff5d73", "#ffd166", "#06d6a0", "#4cc9f0", "#b388ff"];
      // Rows of blocks, like a brick game, wrapping at the bottom edge.
      for (let row = 0; row < 8; row += 1) {
        const y = row * 32 + 6;
        const color = colors[row % colors.length] ?? "#ffd166";
        for (let col = 0; col < 8; col += 1) {
          if (rand() < 0.35) continue;
          ctx.fillStyle = color;
          ctx.fillRect(col * 32 + 3, y, 26, 11);
          ctx.fillStyle = "rgba(255,255,255,0.35)";
          ctx.fillRect(col * 32 + 3, y, 26, 3);
        }
      }
      ctx.fillStyle = "#f4f1ea";
      ctx.fillRect(96, 224, 64, 8);
      ctx.fillRect(124, 208, 8, 8);
    },
    { repeat: true, anisotropy: 2 },
  );
}

/** An abstract picture for the walls, in the palette of the office. */
export function artTexture(seed: number): CanvasTexture | null {
  return make(256, 192, (ctx, w, h) => {
    const rand = rng(seed * 31 + 9);
    const palette = ["#d46a5a", "#3f6e78", "#e8b44c", "#5b6b9a", "#f1ebdd"];
    ctx.fillStyle = "#f1ebdd";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 6; i += 1) {
      ctx.fillStyle = palette[Math.floor(rand() * palette.length)] ?? "#d46a5a";
      ctx.globalAlpha = 0.85;
      if (rand() > 0.5) {
        ctx.beginPath();
        ctx.arc(rand() * w, rand() * h, 18 + rand() * 40, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(
          rand() * w * 0.7,
          rand() * h * 0.7,
          30 + rand() * 90,
          20 + rand() * 60,
        );
      }
    }
    ctx.globalAlpha = 1;
  });
}

/** The whiteboard: a flow with boxes and arrows and a few sticky notes. */
export function whiteboardTexture(): CanvasTexture | null {
  return make(512, 256, (ctx, w, h) => {
    ctx.fillStyle = "#f7f8fa";
    ctx.fillRect(0, 0, w, h);
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#2f6fdb";
    ctx.fillStyle = "#2f6fdb";
    const boxes: [number, number][] = [
      [40, 60],
      [200, 60],
      [360, 60],
    ];
    for (const [x, y] of boxes) ctx.strokeRect(x, y, 110, 56);
    ctx.strokeStyle = "#d9534f";
    ctx.fillStyle = "#d9534f";
    for (const x of [152, 312]) {
      ctx.beginPath();
      ctx.moveTo(x, 88);
      ctx.lineTo(x + 46, 88);
      ctx.moveTo(x + 36, 78);
      ctx.lineTo(x + 46, 88);
      ctx.lineTo(x + 36, 98);
      ctx.stroke();
    }
    ctx.strokeStyle = "#2b2f3a";
    ctx.lineWidth = 3;
    for (let i = 0; i < 4; i += 1) {
      ctx.beginPath();
      ctx.moveTo(40, 160 + i * 20);
      ctx.lineTo(240 - (i % 2) * 50, 160 + i * 20);
      ctx.stroke();
    }
    const notes = ["#ffe066", "#ff9aa2", "#9be7a6"];
    notes.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(300 + i * 62, 150 + (i % 2) * 18, 54, 54);
    });
  });
}

/** A pinboard with columns of sticky notes. */
export function kanbanTexture(): CanvasTexture | null {
  return make(512, 256, (ctx, w, h) => {
    ctx.fillStyle = "#c9a36b";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#f7f1e1";
    for (let c = 0; c < 3; c += 1) {
      ctx.fillRect(14 + c * 166, 14, 156, h - 28);
    }
    const rand = rng(21);
    const notes = ["#ffe066", "#ff9aa2", "#9be7a6", "#8ecdf5"];
    for (let c = 0; c < 3; c += 1) {
      for (let r = 0; r < 3 - c; r += 1) {
        ctx.fillStyle = notes[Math.floor(rand() * notes.length)] ?? "#ffe066";
        ctx.fillRect(28 + c * 166, 28 + r * 70, 56, 56);
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.fillRect(36 + c * 166, 44 + r * 70, 40, 3);
        ctx.fillRect(36 + c * 166, 54 + r * 70, 30, 3);
      }
    }
  });
}
