import type { CS2GameState } from "../../types/gamestate";
import { SERVER_URL } from "../../config";
import { GRENADE_ICONS, EQUIPMENT_ICONS } from "../../utils/overlay";
import { radarKey, type radarFit } from "./radarTheme";
import { bombView, easeView, wholeRadar } from "./radarZoom";

/** What the radar shows. */
export interface RadarState {
  allPlayers: NonNullable<CS2GameState["allplayers"]>;
  grenades?: CS2GameState["grenades"];
  bomb?: CS2GameState["bomb"];
  spectatingId?: string;
  /** Rings the players whom the planted bomb would kill where they stand. */
  blast?: boolean;
  /** Goes closer to the planted bomb, as far as everyone alive stays in the picture. */
  zoom?: boolean;
  settings: { radar_theme?: string; ct_color?: string; t_color?: string };
}
export interface RadarMap {
  radar_url: string;
  radar_lower_url?: string | null;
  pos_x: number;
  pos_y: number;
  scale: number;
  /** Height that divides the levels of a map like Nuke. */
  threshold?: number | null;
}
/** A map and how its picture fits on the canvas. */
interface View {
  map: RadarMap;
  fit: ReturnType<typeof radarFit>;
}

// Canvas size and rendering constants
export const RADAR_SIZE = 350;
const DOT_RADIUS = 11;
const SMOKE_RADIUS = 14;
/** Seconds a smoke stands, as the recordings show. CS2 counts them in `effecttime`, from the moment it opens. */
const SMOKE_SECONDS = 22;
const GRENADE_ICON_SIZE = 14;
const BOMB_ICON_SIZE = 14;
const BOMB_PLANTED_ICON_SIZE = 16;
const DEATH_MARKER_SIZE = 6;
const BOMB_CARRIER_COLOR = "#ff4d42";
const BLAST_COLOR = "#ff2d20";
const BLAST_RING = 4;
const INFERNO_FLAME_RADIUS = 5;
const EXPLOSION_START_RADIUS = 10;
const EXPLOSION_GROWTH_FACTOR = 30;
const EXPLOSION_DURATION = 800; // ms
const LERP_SPEED = 8;
/** Most of a zoom takes about 0.6 seconds at this speed. */
const ZOOM_SPEED = 5;
/** Room for a dot with its rings and pip at the edge of a zoomed radar. */
const ZOOM_MARGIN = 26;
const DEATH_FADE_DURATION = 2500;

type Point = { x: number; y: number };

interface InterpolatedPlayer {
  x: number;
  y: number;
  z: number;
  yaw: number;
  color: string;
  id: string;
  team: "CT" | "T";
}

interface DeathMarker {
  x: number;
  y: number;
  z: number;
  team: "CT" | "T";
  time: number;
}

interface Explosion {
  x: number;
  y: number;
  z: number;
  startTime: number;
  type: "frag" | "flashbang";
}

// --- Utility Functions ---

/** Parses a GSI position string "x,y,z" into numbers. Returns null if invalid. */
const parseVector = (posStr: string | undefined): { x: number; y: number; z: number } | null => {
  if (!posStr) return null;
  const parts = posStr.split(",").map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  return { x: parts[0], y: parts[1], z: parts[2] };
};

/** Draws the radar on a canvas, one frame after the other. It remembers what moves between two updates of the game,
    also while the map or its pictures change. */
export class RadarRenderer {
  /** The pictures of the map. They may change while it draws. */
  images: { upper: CanvasImageSource | null; lower: CanvasImageSource | null } = { upper: null, lower: null };
  private state: RadarState;
  private view!: View;
  private ctx!: CanvasRenderingContext2D;
  /** The part of the picture that shows. */
  private part = wholeRadar(RADAR_SIZE);
  /** Whether the lower level of the map is on. */
  private lower = false;
  private lastFrame = performance.now();
  private icons: Record<string, HTMLImageElement> = {};
  private players: Record<string, InterpolatedPlayer> = {};
  private deathMarkers = new Map<string, DeathMarker>();
  private explosions = new Map<string, Explosion>();
  private trails = new Map<string, Array<{ x: number; y: number }>>();
  /** The grenades of the last frame. */
  private before: CS2GameState["grenades"] = {};

  constructor(state: RadarState) {
    this.state = state;
  }

  /** Takes the next state of the game. */
  update(state: RadarState) {
    this.state = state;
  }

  loadIcons() {
    const urls = { ...GRENADE_ICONS, bomb: EQUIPMENT_ICONS.c4, bomb_planted: EQUIPMENT_ICONS.planted_c4 };
    Object.entries(urls).forEach(([key, url]) => {
      const img = new Image();
      img.src = `${SERVER_URL}${url}`;
      img.crossOrigin = "anonymous";
      img.onload = () => {
        this.icons[key] = img;
      };
    });
  }

  /** Draws until the returned function is called. */
  start(canvas: HTMLCanvasElement, view: View) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    this.ctx = ctx;
    this.view = view;

    // High DPI support
    const dpr = Math.max(2, window.devicePixelRatio || 1);
    canvas.width = RADAR_SIZE * dpr;
    canvas.height = RADAR_SIZE * dpr;
    ctx.scale(dpr, dpr);

    // Enable anti-aliasing for smoother rendering
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    let frame = 0;
    const next = (now: number) => {
      this.draw(now);
      frame = requestAnimationFrame(next);
    };
    frame = requestAnimationFrame(next);
    return () => cancelAnimationFrame(frame);
  }

  private draw(now: number) {
    const seconds = (now - this.lastFrame) / 1000, timestamp = Date.now();
    this.lastFrame = now;
    this.noticeExplosions(timestamp);
    this.movePlayers(seconds, timestamp);
    const activeRadar = this.chooseLayer();
    this.moveZoom(seconds);

    const { ctx } = this, { fit } = this.view, { x, y, span } = this.part;
    ctx.clearRect(0, 0, RADAR_SIZE, RADAR_SIZE);
    ctx.save();
    ctx.scale(RADAR_SIZE / span, RADAR_SIZE / span);
    ctx.translate(span / 2 - x, span / 2 - y);
    ctx.translate(fit.x * RADAR_SIZE, fit.y * RADAR_SIZE);
    ctx.scale(fit.scale, fit.scale);
    this.drawBackground(activeRadar);
    this.drawGrenades();
    this.drawExplosions(timestamp);
    this.drawDeathMarkers(timestamp);
    // Below the players, so it never covers the number of who stands on it.
    this.drawBomb();
    this.drawPlayers();
    ctx.restore();

    this.before = this.state.grenades || {};
  }

  /** Goes closer while the bomb is planted, and back afterwards. */
  private moveZoom(seconds: number) {
    const { fit } = this.view, { zoom, bomb } = this.state;
    const onPicture = (p: Point) => ({ x: fit.x * RADAR_SIZE + p.x * fit.scale, y: fit.y * RADAR_SIZE + p.y * fit.scale });
    const bombVec = zoom ? parseVector(bomb?.position) : null;
    const target = bombVec
      ? bombView(onPicture(this.toCanvas(bombVec.x, bombVec.y)), Object.values(this.players).map(onPicture), RADAR_SIZE, ZOOM_MARGIN * fit.scale)
      : wholeRadar(RADAR_SIZE);
    this.part = easeView(this.part, target, 1 - Math.exp(-ZOOM_SPEED * seconds));
  }

  /** Draws around a point of the map. What is drawn keeps its size when the radar zooms. */
  private drawAt({ x, y }: Point, paint: () => void) {
    const { ctx } = this, size = this.part.span / RADAR_SIZE;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    paint();
    ctx.restore();
  }

  /** World-to-canvas coordinate conversion */
  private toCanvas(wx: number, wy: number) {
    const { map } = this.view;
    return {
      x: ((wx - map.pos_x) / map.scale) * (RADAR_SIZE / 1024),
      y: ((map.pos_y - wy) / map.scale) * (RADAR_SIZE / 1024),
    };
  }
  private get splitZ() {
    return this.view.map.threshold ?? null;
  }
  /** Whether something at this height is on the level that shows. */
  private visible(z: number) {
    return this.splitZ === null || this.lower === (z < this.splitZ);
  }
  private color(team: "CT" | "T") {
    const { ct_color, t_color } = this.state.settings;
    return team === "CT" ? ct_color || "#3b82f6" : t_color || "#f97316";
  }

  /** Shows the level of the spectated player, and returns its picture. */
  private chooseLayer() {
    const { spectatingId } = this.state, { images, splitZ } = this;
    const watched = spectatingId ? this.players[spectatingId] : Object.values(this.players)[0];
    this.lower = !!(splitZ !== null && images.lower && (watched?.z ?? 9999) < splitZ);
    return this.lower ? images.lower : images.upper;
  }

  /** Detect when a grenade disappears to trigger explosion effect */
  private noticeExplosions(timestamp: number) {
    const { grenades: gData } = this.state;
    Object.entries(this.before || {}).forEach(([gid, prevG]) => {
      if ((!gData || !gData[gid]) && (prevG.type === "flashbang" || prevG.type === "frag")) {
        const gVec = parseVector(prevG.position);
        if (!this.explosions.has(gid) && gVec) {
          const gp = this.toCanvas(gVec.x, gVec.y);
          this.explosions.set(gid, {
            x: gp.x,
            y: gp.y,
            z: gVec.z,
            startTime: timestamp,
            type: prevG.type,
          });
        }
      }
    });
  }

  /** Interpolate player positions */
  private movePlayers(seconds: number, timestamp: number) {
    Object.entries(this.state.allPlayers).forEach(([id, p]) => {
      const isAlive = p.state?.health > 0;
      if (!isAlive) {
        if (this.players[id]) {
          this.deathMarkers.set(id, {
            x: this.players[id].x,
            y: this.players[id].y,
            z: this.players[id].z,
            team: p.team,
            time: timestamp,
          });
          delete this.players[id];
        }
        return;
      }

      const pVec = parseVector(p.position);
      if (!pVec) return;
      const targetPos = this.toCanvas(pVec.x, pVec.y);
      const fVec = parseVector(p.forward) ?? { x: 1, y: 0, z: 0 };
      const targetYaw = Math.atan2(-fVec.y, fVec.x);

      if (!this.players[id]) {
        this.players[id] = {
          x: targetPos.x,
          y: targetPos.y,
          z: pVec.z,
          yaw: targetYaw,
          color: this.color(p.team),
          id,
          team: p.team,
        };
      } else {
        const curr = this.players[id];
        let dYaw = targetYaw - curr.yaw;
        if (dYaw > Math.PI) dYaw -= Math.PI * 2;
        if (dYaw < -Math.PI) dYaw += Math.PI * 2;

        const lerpVal = 1 - Math.exp(-LERP_SPEED * seconds);
        this.players[id] = {
          ...curr,
          x: curr.x + (targetPos.x - curr.x) * lerpVal,
          y: curr.y + (targetPos.y - curr.y) * lerpVal,
          z: pVec.z,
          yaw: curr.yaw + dYaw * lerpVal,
          color: this.color(p.team),
        };
      }
    });
  }

  private drawBackground(activeRadar: CanvasImageSource | null) {
    const { ctx } = this;
    if (activeRadar === this.images.lower && this.images.upper &&
        radarKey(this.view.map.radar_lower_url) === "de_nuke_lower") {
      ctx.globalAlpha = 0.16;
      ctx.drawImage(this.images.upper, 0, 0, RADAR_SIZE, RADAR_SIZE);
      ctx.globalAlpha = 1;
    }
    if (activeRadar) {
      ctx.drawImage(activeRadar, 0, 0, RADAR_SIZE, RADAR_SIZE);
    }
  }

  private drawGrenades() {
    const { ctx } = this;
    Object.entries(this.state.grenades || {}).forEach(([gid, g]) => {
      // Inferno has flames instead of position — render each flame individually
      if (g.type === "inferno" && g.flames) {
        ctx.fillStyle = "rgba(255, 80, 0, 0.45)";
        Object.values(g.flames).forEach((flamePosStr) => {
          const flameVec = parseVector(flamePosStr);
          if (!flameVec || !this.visible(flameVec.z)) return;
          const fp = this.toCanvas(flameVec.x, flameVec.y);
          ctx.beginPath();
          ctx.arc(fp.x, fp.y, INFERNO_FLAME_RADIUS, 0, Math.PI * 2);
          ctx.fill();
        });
        return;
      }

      const gVec = parseVector(g.position);
      if (!gVec || !this.visible(gVec.z)) return;
      const gp = this.toCanvas(gVec.x, gVec.y);

      // Smoke/grenade is stationary if velocity is missing, zero, or near-zero
      const velocityVec = parseVector(g.velocity);
      const isStationary = !velocityVec || (Math.abs(velocityVec.x) < 0.1 && Math.abs(velocityVec.y) < 0.1 && Math.abs(velocityVec.z) < 0.1);

      // Trajectory trail: record and draw only while in-flight
      if (isStationary) this.trails.delete(gid);
      else this.drawTrail(gid, gp);

      // Smoke: icon in-flight, cloud when deployed
      if (g.type === "smoke") {
        // It can lie still before it opens, and still roll a little when it does.
        const open = Number(g.effecttime);
        if (open > 0 || (g.effecttime === undefined && isStationary)) {
          this.drawSmoke(gp, open);
        } else {
          this.drawIcon("smoke", gp);
        }
      } else if (g.type === "frag" || g.type === "flashbang") {
        if (!isStationary) this.drawIcon(g.type, gp);
      } else if (g.type === "decoy" || g.type === "firebomb") {
        this.drawIcon(g.type, gp);
      }
    });
  }

  /** The way a grenade in the air has come. */
  private drawTrail(gid: string, { x, y }: Point) {
    const { ctx } = this;
    const trail = this.trails.get(gid) || [];
    trail.push({ x, y });
    this.trails.set(gid, trail);
    if (trail.length > 1) {
      ctx.save();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(trail[0].x, trail[0].y);
      for (let i = 1; i < trail.length; i++) {
        ctx.lineTo(trail[i].x, trail[i].y);
      }
      ctx.stroke();
      ctx.restore();
    }
  }
  private drawSmoke({ x, y }: Point, open: number) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(x, y, SMOKE_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
    ctx.fill();
    // The ring runs out clockwise with the time the smoke has left.
    const left = Math.max(0, 1 - open / SMOKE_SECONDS);
    if (left > 0) {
      ctx.beginPath();
      ctx.arc(x, y, SMOKE_RADIUS, -Math.PI / 2 + (1 - left) * Math.PI * 2, Math.PI * 1.5);
      ctx.strokeStyle = "white";
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
  }
  private drawIcon(key: string, p: Point) {
    const { ctx } = this, icon = this.icons[key];
    if (!icon) return;
    this.drawAt(p, () => {
      ctx.globalAlpha = 0.85;
      ctx.drawImage(icon, -GRENADE_ICON_SIZE / 2, -GRENADE_ICON_SIZE / 2, GRENADE_ICON_SIZE, GRENADE_ICON_SIZE);
    });
  }

  private drawExplosions(timestamp: number) {
    const { ctx } = this, { grenades: gData } = this.state;
    this.explosions.forEach((ex, gid) => {
      const explosionProgress = Math.min(1, (timestamp - ex.startTime) / EXPLOSION_DURATION);

      // Remove if animation finished AND grenade entity is gone from GSI
      if (explosionProgress >= 1) {
        if (!gData || !gData[gid]) {
          this.explosions.delete(gid);
        }
        return;
      }

      if (!this.visible(ex.z)) return;

      ctx.save();
      ctx.globalAlpha = Math.max(0, 0.8 - explosionProgress);
      ctx.beginPath();
      ctx.arc(ex.x, ex.y, EXPLOSION_START_RADIUS + explosionProgress * EXPLOSION_GROWTH_FACTOR, 0, Math.PI * 2);
      ctx.fillStyle = ex.type === "frag" ? "rgba(255, 160, 50, 0.7)" : "rgba(255, 255, 200, 0.8)";
      ctx.fill();
      ctx.restore();
    });

    // Clear trails for grenades that no longer exist
    this.trails.forEach((_trail, gid) => {
      if (!gData || !gData[gid]) this.trails.delete(gid);
    });
  }

  private drawDeathMarkers(timestamp: number) {
    const { ctx } = this;
    this.deathMarkers.forEach((m, id) => {
      const age = timestamp - m.time;
      if (age > DEATH_FADE_DURATION) {
        this.deathMarkers.delete(id);
        return;
      }
      if (!this.visible(m.z)) return;

      this.drawAt(m, () => {
        ctx.globalAlpha = 1 - age / DEATH_FADE_DURATION;
        ctx.strokeStyle = this.color(m.team);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-DEATH_MARKER_SIZE, -DEATH_MARKER_SIZE);
        ctx.lineTo(DEATH_MARKER_SIZE, DEATH_MARKER_SIZE);
        ctx.moveTo(DEATH_MARKER_SIZE, -DEATH_MARKER_SIZE);
        ctx.lineTo(-DEATH_MARKER_SIZE, DEATH_MARKER_SIZE);
        ctx.stroke();
      });
    });
  }

  private drawBomb() {
    const { ctx } = this, { bomb: bData } = this.state;
    // Whoever carries the bomb has a red dot instead.
    if (bData?.state === "carried" || bData?.state === "planting") return;
    const bVec = parseVector(bData?.position);
    if (!bVec) return;
    const bPos = this.toCanvas(bVec.x, bVec.y);
    if (!this.visible(bVec.z)) return;

    const isPlanted = bData!.state === "planted" || bData!.state === "defusing";
    const iconKey = isPlanted ? "bomb_planted" : "bomb";
    const icon = this.icons[iconKey];
    const bombSize = isPlanted ? BOMB_PLANTED_ICON_SIZE : BOMB_ICON_SIZE;

    this.drawAt(bPos, () => {
      ctx.shadowBlur = 4;
      ctx.shadowColor = "rgba(0,0,0,0.5)";
      if (icon) {
        ctx.drawImage(icon, -bombSize / 2, -bombSize / 2, bombSize, bombSize);
      } else {
        // Fallback: red square
        ctx.fillStyle = "#ff0000";
        ctx.fillRect(-5, -5, 10, 10);
        ctx.strokeStyle = "white";
        ctx.lineWidth = 1;
        ctx.strokeRect(-5, -5, 10, 10);
      }
    });
  }

  private drawPlayers() {
    const { ctx } = this, { allPlayers: players, spectatingId: watchedId, blast } = this.state;
    // The spectated player goes last so nobody covers them.
    const ordered = Object.values(this.players).sort((a, b) => Number(a.id === watchedId) - Number(b.id === watchedId));
    ordered.forEach((p) => {
      if (!this.visible(p.z)) return;
      const watched = p.id === watchedId;
      const player = players[p.id];
      const rim = DOT_RADIUS + (watched ? 4 : 0);
      // Outside the white ring of the spectated player, so both stay visible.
      const doomed = blast && player?.state?.health_c4_preview === 0;
      const edge = rim + (doomed ? BLAST_RING : 0);

      this.drawAt(p, () => {
        if (doomed) {
          ctx.beginPath();
          ctx.arc(0, 0, edge, 0, Math.PI * 2);
          ctx.fillStyle = BLAST_COLOR;
          ctx.fill();
        }

        if (watched) {
          ctx.beginPath();
          ctx.arc(0, 0, rim, 0, Math.PI * 2);
          ctx.fillStyle = "white";
          ctx.fill();
        }

        // Direction pip
        ctx.save();
        ctx.rotate(p.yaw);
        ctx.shadowBlur = 3;
        ctx.shadowColor = "rgba(0,0,0,0.5)";
        ctx.beginPath();
        ctx.moveTo(edge - 2, -5);
        ctx.lineTo(edge + 7, 0);
        ctx.lineTo(edge - 2, 5);
        ctx.closePath();
        ctx.fillStyle = "white";
        ctx.fill();
        ctx.restore();

        // Player circle
        ctx.save();
        ctx.shadowBlur = 5;
        ctx.shadowColor = "rgba(0,0,0,0.6)";
        ctx.beginPath();
        ctx.arc(0, 0, DOT_RADIUS, 0, Math.PI * 2);
        const carrier = Object.values(player?.weapons || {}).some((w) => w.type === "C4");
        ctx.fillStyle = carrier ? BOMB_CARRIER_COLOR : p.color;
        ctx.fill();
        // A flashed player turns white, as strongly as the flash hit.
        const flashed = Math.min(1, (player?.state?.flashed || 0) / 255);
        if (flashed > 0) {
          ctx.shadowColor = "transparent";
          ctx.fillStyle = `rgba(255, 255, 255, ${flashed})`;
          ctx.fill();
        }
        ctx.strokeStyle = "#101114";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();

        // Player number (observer_slot)
        const slot = player?.observer_slot;
        if (slot !== undefined) {
          ctx.fillStyle = "#101114";
          ctx.font = "bold 15px Arial, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(slot.toString(), 0, 1);
        }
      });
    });
  }
}
