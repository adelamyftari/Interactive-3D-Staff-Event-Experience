import { gsap } from "gsap";
import { modulo, shuffled } from "@/lib/random";
import { nameKey } from "@/lib/guests";
import { REEL } from "./layout";

/** Projective transform that maps the rectangle (0,0)–(w,h) onto four screen points, as CSS matrix3d. */
function quadToMatrix3d(w: number, h: number, points: { x: number; y: number }[]): string {
  const [p0, p1, p2, p3] = points;
  const adj = (m: number[]) => [
    m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4],
    m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5],
    m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3],
  ];
  const mul = (a: number[], b: number[]) => {
    const c = new Array<number>(9);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) c[3 * i + j] = a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j];
    return c;
  };
  const mulVector = (m: number[], v: number[]) => [0, 1, 2].map((i) => m[3 * i] * v[0] + m[3 * i + 1] * v[1] + m[3 * i + 2] * v[2]);
  const basis = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }, d: { x: number; y: number }) => {
    const m = [a.x, b.x, c.x, a.y, b.y, c.y, 1, 1, 1];
    const v = mulVector(adj(m), [d.x, d.y, 1]);
    return mul(m, [v[0], 0, 0, 0, v[1], 0, 0, 0, v[2]]);
  };
  const source = basis({ x: 0, y: 0 }, { x: w, y: 0 }, { x: 0, y: h }, { x: w, y: h });
  const target = basis(p0, p1, p3, p2);
  const t = mul(target, adj(source)).map((value, _, all) => value / all[8]);
  return `matrix3d(${t[0]},${t[3]},0,${t[6]},${t[1]},${t[4]},0,${t[7]},0,0,1,0,${t[2]},${t[5]},0,${t[8]})`;
}

interface Row {
  row: HTMLDivElement;
  name: HTMLSpanElement;
  index: number | null;
  opacity: string;
}

interface Fit {
  lines: string[];
  width: number;
}

/**
 * The names on the drum. They are HTML laid exactly over the machine's window, so they stay as
 * sharp as any text on the page. Each name sits on the drum at θ = (position − index) · STEP and
 * is drawn where a real drum would show it: offset by R·sin θ·cos(STEP/2), compressed by cos θ.
 *
 * The reel never decides anything: the winner is drawn on the server first, and the reel is
 * told which name to stop on.
 */
export class ReelView {
  private static readonly ROWS = 7;
  /** A full draw: top speed in names per second, and how long each phase lasts in seconds. */
  private static readonly DRAW = { speed: 22, accelerate: 0.9, cruise: 1.6, brake: 4.6 };
  /** The deceleration: power5.out cut at 65 %, so the last names pass one by one. */
  private static readonly BRAKE_CUT = 0.65;
  private static readonly BRAKE_SLOPE = (5 * ReelView.BRAKE_CUT) / (1 - (1 - ReelView.BRAKE_CUT) ** 5);

  private readonly element: HTMLElement;
  private readonly rows: Row[] = [];
  private readonly fits = new Map<string, Fit>();
  private readonly measure: CanvasRenderingContext2D;
  private readonly fontFamily: string;
  private names: string[] = [];
  /** Names placed on particular slots of the strip: the winner's landing place. */
  private readonly placed = new Map<number, string>();
  private drawnPosition: number | null = null;
  private previous = 0;
  private smear = -1;
  private dim = "";
  private transform = "";
  private size = { width: 0, height: 0 };
  private timeline: gsap.core.Timeline | gsap.core.Tween | null = null;

  /** Position on the strip, in names. Animated by GSAP. */
  position = 0;
  /** Names per second, measured each frame. */
  speed = 0;

  constructor(element: HTMLElement, drum: HTMLElement, fontFamily: string) {
    this.element = element;
    this.fontFamily = fontFamily;
    this.measure = document.createElement("canvas").getContext("2d")!;
    for (let i = 0; i < ReelView.ROWS; i++) {
      const row = document.createElement("div");
      row.className = "reel-row";
      const name = document.createElement("span");
      name.className = "reel-name";
      row.append(name);
      drum.append(row);
      this.rows.push({ row, name, index: null, opacity: "" });
    }
  }

  dispose() {
    this.timeline?.kill();
    for (const { row } of this.rows) row.remove();
  }

  get isEmpty() {
    return this.names.length === 0;
  }

  /**
   * Loads a list in a random display order.
   * "keep" leaves the visible names in place, "now" redraws them, "roll" turns the drum to the new list.
   */
  setNames(names: string[], refresh: "keep" | "now" | "roll") {
    this.names = shuffled(names);
    if (refresh === "keep") return;
    this.clearHighlight();
    this.placed.clear();
    for (const row of this.rows) row.index = null;
    this.drawnPosition = null;
    if (refresh === "roll") {
      this.timeline?.kill();
      this.timeline = gsap.to(this, { position: Math.round(this.position) + 6, duration: 1.1, ease: "power3.inOut" });
    }
  }

  /**
   * Turns the reel and stops with `name` exactly in the middle. Velocity is continuous from
   * start to stop: a steady acceleration, a cruise, then a long, slowing brake.
   */
  spinTo(name: string, { onTick, onLand, reducedMotion }: { onTick: () => void; onLand: () => void; reducedMotion: boolean }) {
    this.timeline?.kill();
    this.clearHighlight();
    this.placed.clear();
    const start = Math.round(this.position);
    let passed = start;
    const tick = () => {
      const current = Math.floor(this.position + 0.5);
      if (current !== passed) {
        passed = current;
        onTick();
      }
    };

    if (reducedMotion) {
      const target = start + 12;
      this.place(name, target);
      this.timeline = gsap.timeline({ onUpdate: tick }).to(this, { position: target, duration: 1.4, ease: "power2.out" }).call(onLand);
      return;
    }

    const { speed, accelerate, cruise, brake } = ReelView.DRAW;
    const accelerateDistance = (speed * accelerate) / 2;
    const cruiseDistance = speed * cruise;
    /* Whole names only: the brake stretches a little so the reel stops exactly on the winner. */
    const travel = Math.ceil(accelerateDistance + cruiseDistance + (speed * brake) / ReelView.BRAKE_SLOPE);
    const brakeDistance = travel - accelerateDistance - cruiseDistance;
    const brakeTime = (brakeDistance * ReelView.BRAKE_SLOPE) / speed;
    const target = start + travel;
    this.place(name, target);

    const powerOut = (t: number) => 1 - (1 - t) ** 5;
    const offsetAt = (t: number) => {
      if (t < accelerate) return accelerateDistance * (t / accelerate) ** 2;
      if (t < accelerate + cruise) return accelerateDistance + speed * (t - accelerate);
      const progress = Math.min((t - accelerate - cruise) / brakeTime, 1);
      return accelerateDistance + cruiseDistance + (brakeDistance * powerOut(progress * ReelView.BRAKE_CUT)) / powerOut(ReelView.BRAKE_CUT);
    };
    const clock = { t: 0 };
    const total = accelerate + cruise + brakeTime;
    this.timeline = gsap.timeline()
      .to(clock, {
        t: total,
        duration: total,
        ease: "none",
        onUpdate: () => {
          this.position = start + offsetAt(clock.t);
          tick();
        },
      })
      .call(() => {
        this.position = target;
        onLand();
      })
      /* The detent catches the drum: a small dip past the line and back, never far enough to show another name. */
      .to(this, { position: target + 0.03, duration: 0.08, ease: "power1.out" })
      .to(this, { position: target, duration: 0.34, ease: "power2.out" });
  }

  /** The winning name takes the ink of the cabinet: a change of colour, nothing drawn over it. */
  highlight() {
    const index = Math.round(this.position);
    for (const row of this.rows) row.row.classList.toggle("is-won", row.index === index);
    this.element.classList.add("is-won");
  }

  clearHighlight() {
    this.element.classList.remove("is-won");
    for (const { row } of this.rows) row.classList.remove("is-won");
  }

  /** Dims the names behind the winner announcement (0..1). */
  setDim(amount: number) {
    const value = amount.toFixed(3);
    if (value === this.dim) return;
    this.dim = value;
    this.element.style.setProperty("--dim", value);
  }

  update(dt: number) {
    this.speed = Math.abs(this.position - this.previous) / Math.max(dt, 0.001);
    this.previous = this.position;
  }

  /** Lays the names over the window as the camera sees it: four corners in CSS pixels, clockwise from top left. */
  sync(corners: { x: number; y: number }[]) {
    const [topLeft, topRight, , bottomLeft] = corners;
    /* Sized as it appears on screen, so the transform stays close to a translation and the text stays crisp. */
    const width = Math.round(Math.hypot(topRight.x - topLeft.x, topRight.y - topLeft.y));
    const height = Math.round(Math.hypot(bottomLeft.x - topLeft.x, bottomLeft.y - topLeft.y));
    if (width !== this.size.width || height !== this.size.height) {
      this.size = { width, height };
      this.element.style.width = `${width}px`;
      this.element.style.height = `${height}px`;
      this.drawnPosition = null;
    }
    const transform = quadToMatrix3d(width, height, corners.map(({ x, y }) => ({ x: Math.round(x * 4) / 4, y: Math.round(y * 4) / 4 })));
    if (transform !== this.transform) {
      this.transform = transform;
      this.element.style.transform = transform;
    }
    this.syncRows();
  }

  private syncRows() {
    const smear = Math.min(Math.round((this.speed / 24) * 8) / 8, 1);
    if (smear !== this.smear) {
      this.smear = smear;
      this.element.style.setProperty("--smear", String(smear));
    }
    if (this.position === this.drawnPosition) return;
    this.drawnPosition = this.position;

    const { STEP, drum, halfHeight } = REEL;
    const radius = (drum.radius / (halfHeight * 2)) * this.size.height;
    const limit = Math.asin(Math.min(halfHeight / drum.radius, 1)) + STEP / 2;
    const base = Math.round(this.position);
    for (let offset = -3; offset <= 3; offset++) {
      const index = base + offset;
      const row = this.rows[modulo(index, ReelView.ROWS)];
      const angle = (this.position - index) * STEP;
      if (Math.abs(angle) > limit) {
        row.row.style.visibility = "hidden";
        continue;
      }
      if (row.index !== index) {
        row.index = index;
        this.write(row, this.nameAt(index));
        row.row.classList.remove("is-won");
      }
      const shift = radius * Math.sin(angle) * Math.cos(STEP / 2);
      /* Names away from the middle step back, so the middle one leads. */
      const away = Math.min(Math.abs(angle) / STEP, 1.6);
      const opacity = (1 - away * 0.3).toFixed(3);
      if (opacity !== row.opacity) {
        row.opacity = opacity;
        row.row.style.opacity = opacity;
      }
      row.row.style.visibility = "visible";
      row.row.style.transform = `translateY(${shift.toFixed(2)}px) scaleY(${Math.cos(angle).toFixed(4)})`;
    }
  }

  private nameAt(index: number) {
    return this.placed.get(index) ?? (this.names.length ? this.names[modulo(index, this.names.length)] : "");
  }

  /**
   * Puts the winner on the slot where the reel will stop. Rows already on screen keep their
   * names, so nothing visibly changes. Nearby slots never repeat the winner's name.
   */
  private place(name: string, index: number) {
    this.placed.set(index, name);
    const key = nameKey(name);
    const others = this.names.filter((other) => nameKey(other) !== key);
    for (let offset = -3; offset <= 3; offset++) {
      if (offset === 0 || nameKey(this.nameAt(index + offset)) !== key) continue;
      this.placed.set(index + offset, others.length ? others[modulo(index + offset, others.length)] : "");
    }
  }

  /** Fills a row, on one line, or on two when one line would make the name too small. */
  private write(row: Row, name: string) {
    const fit = this.fit(name);
    row.name.replaceChildren(...fit.lines.map((line) => Object.assign(document.createElement("span"), { textContent: line })));
    row.name.style.setProperty("--w", fit.width.toFixed(4));
    row.name.classList.toggle("is-two-lines", fit.lines.length > 1);
  }

  /**
   * Width of the name per pixel of font size, measured with the page's own font. The CSS sizes the
   * text from the reel's size (container units), so it never needs measuring again.
   */
  private fit(name: string): Fit {
    const known = this.fits.get(name);
    if (known) return known;
    const ctx = this.measure;
    ctx.font = `700 100px ${this.fontFamily}`;
    ctx.letterSpacing = "-1.5px";
    const widthOf = (text: string) => ctx.measureText(text).width / 100;
    const aspect = REEL.halfWidth / REEL.halfHeight;
    /* Sizes as a share of the reel height, as in the stylesheet: 17 % on one line, 10 % on two. */
    const single = Math.min(0.17, (0.86 * aspect) / widthOf(name));
    let fit: Fit = { lines: [name], width: widthOf(name) };
    const words = name.split(" ");
    if (single < 0.11 && words.length > 1) {
      let best: Fit | null = null;
      for (let split = 1; split < words.length; split++) {
        const lines = [words.slice(0, split).join(" "), words.slice(split).join(" ")];
        const width = Math.max(...lines.map(widthOf));
        if (!best || width < best.width) best = { lines, width };
      }
      if (best && Math.min(0.1, (0.86 * aspect) / best.width) > single) fit = best;
    }
    this.fits.set(name, fit);
    return fit;
  }
}
