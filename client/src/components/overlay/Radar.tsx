import { memo, useEffect, useRef, useState } from "react";
import type { CS2GameState } from "../../types/gamestate";
import { SERVER_URL, imageUrl } from "../../config";
import { radarFit, radarKey, radarUrl, readPalette } from "./radarTheme";
import { bombView, easeView, wholeRadar } from "./radarZoom";
import { GRENADE_ICONS, EQUIPMENT_ICONS } from "../../utils/overlay";

// --- Type Definitions ---

interface RadarSettings {
  radar_theme?: string;
  ct_color?: string;
  t_color?: string;
}

interface RadarProps {
  allPlayers: NonNullable<CS2GameState["allplayers"]>;
  grenades?: CS2GameState["grenades"];
  bomb?: CS2GameState["bomb"];
  spectatingId?: string;
  /** Rings the players whom the planted bomb would kill where they stand. */
  blast?: boolean;
  /** Goes closer to the planted bomb, as far as everyone alive stays in the picture. */
  zoom?: boolean;
  mapData: {
    radar_url: string;
    radar_lower_url?: string | null;
    pos_x: number;
    pos_y: number;
    scale: number;
    threshold?: number | null;
  };
  settings: RadarSettings;
}

// Canvas size and rendering constants
const RADAR_SIZE = 350;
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


export default memo(function RadarCanvas({ allPlayers, grenades, mapData, bomb, settings, spectatingId, blast = false, zoom = false }: RadarProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [imgLoaded, setImgLoaded] = useState(false);
  const images = useRef<{ upper: CanvasImageSource | null; lower: CanvasImageSource | null }>({ upper: null, lower: null });

  // Pre-loaded icon images for bomb and grenades
  const iconImages = useRef<Record<string, HTMLImageElement>>({});

  // Refs for animation loop state (avoids re-renders)
  const stateRef = useRef({ allPlayers, bomb, grenades, settings, spectatingId, blast, zoom });
  const view = useRef(wholeRadar(RADAR_SIZE));
  const renderState = useRef<Record<string, InterpolatedPlayer>>({});
  const lastFrameTime = useRef<number>(performance.now());
  const deathMarkers = useRef<Map<string, DeathMarker>>(new Map());
  const explosions = useRef<Map<string, Explosion>>(new Map());
  const grenadeTrails = useRef<Map<string, Array<{ x: number; y: number }>>>(new Map());
  const prevGrenades = useRef<CS2GameState["grenades"]>({});

  // Z-threshold for multi-level maps (Nuke, Vertigo, Train) — null means single-level
  const splitZ = mapData.threshold ?? null;

  // Update refs when props change
  useEffect(() => {
    stateRef.current = { allPlayers, bomb, grenades, settings, spectatingId, blast, zoom };
  }, [allPlayers, bomb, grenades, settings, spectatingId, blast, zoom]);



  // Load radar background images
  const themed = !!radarKey(mapData.radar_url);
  const theme = themed ? settings.radar_theme : undefined;
  useEffect(() => {
    let active = true;
    setImgLoaded(false);
    const loadImg = (url?: string | null) =>
      new Promise<HTMLImageElement | null>((res) => {
        if (!url) return res(null);
        const img = new Image();
        // The canvas is only drawn and never read, so images from a CDN need no CORS headers.
        img.onload = () => res(img);
        img.onerror = () => res(null);
        img.src = url.startsWith('data:image/svg+xml;charset=utf-8,') ? url : imageUrl(url);
      });

    async function loadLayer(url?: string | null) {
      const key = radarKey(url);
      if (key) {
        const image = await radarUrl(key, readPalette(theme)).then(loadImg).catch(() => null);
        if (image) return image;
      }
      return loadImg(url);
    }
    Promise.all([loadLayer(mapData.radar_url), loadLayer(mapData.radar_lower_url)]).then(([up, low]) => {
      if (!active) return;
      images.current = { upper: up, lower: low };
      setImgLoaded(true);
    });
    return () => {active = false;};
  }, [mapData.radar_url, mapData.radar_lower_url, themed, theme]);

  // Pre-load bomb and grenade SVG icons for canvas drawing
  useEffect(() => {
    const iconsToLoad = [
      ...Object.entries(GRENADE_ICONS).map(([key, url]) => ({ key, url })),
      { key: "bomb", url: EQUIPMENT_ICONS.c4 },
      { key: "bomb_planted", url: EQUIPMENT_ICONS.planted_c4 },
    ];

    iconsToLoad.forEach(({ key, url }) => {
      const img = new Image();
      img.src = `${SERVER_URL}${url}`;
      img.crossOrigin = "anonymous";
      img.onload = () => {
        iconImages.current[key] = img;
      };
    });
  }, []);

  // Main render loop (requestAnimationFrame)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imgLoaded) return;
    const fit = radarFit(radarKey(mapData.radar_url), readPalette(theme).padding);
    // World-to-canvas coordinate conversion
    const worldToCanvas = (wx: number, wy: number) => ({
      x: ((wx - mapData.pos_x) / mapData.scale) * (RADAR_SIZE / 1024),
      y: ((mapData.pos_y - wy) / mapData.scale) * (RADAR_SIZE / 1024),
    });
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // High DPI support
    const dpr = Math.max(2, window.devicePixelRatio || 1);
    canvas.width = RADAR_SIZE * dpr;
    canvas.height = RADAR_SIZE * dpr;
    ctx.scale(dpr, dpr);

    // Enable anti-aliasing for smoother rendering
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    let frameId: number;

    // --- Drawing Helper Functions ---

    /** Draws around a point of the map. What is drawn keeps its size when the radar zooms. */
    const drawAt = (p: { x: number; y: number }, paint: () => void) => {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(view.current.span / RADAR_SIZE, view.current.span / RADAR_SIZE);
      paint();
      ctx.restore();
    };

    const drawGrenadeIcon = (icon: HTMLImageElement, p: { x: number; y: number }) => drawAt(p, () => {
      ctx.globalAlpha = 0.85;
      ctx.drawImage(icon, -GRENADE_ICON_SIZE / 2, -GRENADE_ICON_SIZE / 2, GRENADE_ICON_SIZE, GRENADE_ICON_SIZE);
    });

    const drawBackground = (activeRadar: CanvasImageSource | null) => {
      if (activeRadar === images.current.lower && images.current.upper &&
          radarKey(mapData.radar_lower_url) === 'de_nuke_lower') {
        ctx.globalAlpha = 0.16;
        ctx.drawImage(images.current.upper, 0, 0, RADAR_SIZE, RADAR_SIZE);
        ctx.globalAlpha = 1;
      }
      if (activeRadar) {
        ctx.drawImage(activeRadar, 0, 0, RADAR_SIZE, RADAR_SIZE);
      }
    };

    const drawGrenades = (
      gData: CS2GameState["grenades"],
      isOnActiveLayer: (z: number) => boolean,
    ) => {
      Object.entries(gData || {}).forEach(([gid, g]) => {
        // Inferno has flames instead of position — render each flame individually
        if (g.type === "inferno" && g.flames) {
          ctx.fillStyle = "rgba(255, 80, 0, 0.45)";
          Object.values(g.flames).forEach((flamePosStr) => {
            const flameVec = parseVector(flamePosStr);
            if (!flameVec || !isOnActiveLayer(flameVec.z)) return;
            const fp = worldToCanvas(flameVec.x, flameVec.y);
            ctx.beginPath();
            ctx.arc(fp.x, fp.y, INFERNO_FLAME_RADIUS, 0, Math.PI * 2);
            ctx.fill();
          });
          return;
        }

        const gVec = parseVector(g.position);
        if (!gVec || !isOnActiveLayer(gVec.z)) return;
        const gp = worldToCanvas(gVec.x, gVec.y);

        // Smoke/grenade is stationary if velocity is missing, zero, or near-zero
        const velocityVec = parseVector(g.velocity);
        const isStationary = !velocityVec || (Math.abs(velocityVec.x) < 0.1 && Math.abs(velocityVec.y) < 0.1 && Math.abs(velocityVec.z) < 0.1);
        const isInFlight = !isStationary;

        // Trajectory trail: record and draw only while in-flight
        if (isInFlight) {
          const trail = grenadeTrails.current.get(gid) || [];
          trail.push({ x: gp.x, y: gp.y });
          grenadeTrails.current.set(gid, trail);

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
        } else {
          grenadeTrails.current.delete(gid);
        }

        // Smoke: icon in-flight, cloud when deployed
        if (g.type === "smoke") {
          // It can lie still before it opens, and still roll a little when it does.
          const open = Number(g.effecttime);
          if (open > 0 || (g.effecttime === undefined && isStationary)) {
            ctx.beginPath();
            ctx.arc(gp.x, gp.y, SMOKE_RADIUS, 0, Math.PI * 2);
            ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
            ctx.fill();
            // The ring runs out clockwise with the time the smoke has left.
            const left = Math.max(0, 1 - open / SMOKE_SECONDS);
            if (left > 0) {
              ctx.beginPath();
              ctx.arc(gp.x, gp.y, SMOKE_RADIUS, -Math.PI / 2 + (1 - left) * Math.PI * 2, Math.PI * 1.5);
              ctx.strokeStyle = "white";
              ctx.lineWidth = 2.5;
              ctx.stroke();
            }
          } else {
            const icon = iconImages.current["smoke"];
            if (icon) {
              drawGrenadeIcon(icon, gp);
            }
          }
        } else if (g.type === "frag" || g.type === "flashbang") {
          if (!isStationary) {
            const icon = iconImages.current[g.type];
            if (icon) {
              drawGrenadeIcon(icon, gp);
            }
          }
        } else if (g.type === "decoy" || g.type === "firebomb") {
          const iconKey = g.type === "firebomb" ? "firebomb" : "decoy";
          const icon = iconImages.current[iconKey];
          if (icon) {
            drawGrenadeIcon(icon, gp);
          }
        }
      });
    };

    const drawExplosions = (
      gData: CS2GameState["grenades"],
      isOnActiveLayer: (z: number) => boolean,
      timestamp: number,
    ) => {
      explosions.current.forEach((ex, gid) => {
        const explosionProgress = Math.min(1, (timestamp - ex.startTime) / EXPLOSION_DURATION);

        // Remove if animation finished AND grenade entity is gone from GSI
        if (explosionProgress >= 1) {
          if (!gData || !gData[gid]) {
            explosions.current.delete(gid);
          }
          return;
        }

        if (!isOnActiveLayer(ex.z)) return;

        ctx.save();
        ctx.globalAlpha = Math.max(0, 0.8 - explosionProgress);
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, EXPLOSION_START_RADIUS + explosionProgress * EXPLOSION_GROWTH_FACTOR, 0, Math.PI * 2);
        ctx.fillStyle = ex.type === "frag" ? "rgba(255, 160, 50, 0.7)" : "rgba(255, 255, 200, 0.8)";
        ctx.fill();
        ctx.restore();
      });

      // Clear trails for grenades that no longer exist
      grenadeTrails.current.forEach((_trail, gid) => {
        if (!gData || !gData[gid]) grenadeTrails.current.delete(gid);
      });
    };

    const drawDeathMarkers = (
      isOnActiveLayer: (z: number) => boolean,
      timestamp: number,
      ctColor: string,
      tColor: string,
    ) => {
      deathMarkers.current.forEach((m, id) => {
        const age = timestamp - m.time;
        if (age > DEATH_FADE_DURATION) {
          deathMarkers.current.delete(id);
          return;
        }
        if (!isOnActiveLayer(m.z)) return;

        drawAt(m, () => {
          ctx.globalAlpha = 1 - age / DEATH_FADE_DURATION;
          ctx.strokeStyle = m.team === "CT" ? ctColor : tColor;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(-DEATH_MARKER_SIZE, -DEATH_MARKER_SIZE);
          ctx.lineTo(DEATH_MARKER_SIZE, DEATH_MARKER_SIZE);
          ctx.moveTo(DEATH_MARKER_SIZE, -DEATH_MARKER_SIZE);
          ctx.lineTo(-DEATH_MARKER_SIZE, DEATH_MARKER_SIZE);
          ctx.stroke();
        });
      });
    };

    const drawPlayers = (
      players: NonNullable<CS2GameState["allplayers"]>,
      isOnActiveLayer: (z: number) => boolean,
      watchedId?: string,
      showBlast?: boolean,
    ) => {
      // The spectated player goes last so nobody covers them.
      const ordered = Object.values(renderState.current).sort((a, b) => Number(a.id === watchedId) - Number(b.id === watchedId));
      ordered.forEach((p) => {
        if (!isOnActiveLayer(p.z)) return;
        const watched = p.id === watchedId;
        const player = players[p.id];
        const rim = DOT_RADIUS + (watched ? 4 : 0);
        // Outside the white ring of the spectated player, so both stay visible.
        const doomed = showBlast && player?.state?.health_c4_preview === 0;
        const edge = rim + (doomed ? BLAST_RING : 0);

        drawAt(p, () => {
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
    };

    const drawBomb = (bData: CS2GameState["bomb"], isOnActiveLayer: (z: number) => boolean) => {
      // Whoever carries the bomb has a red dot instead.
      if (bData?.state === "carried" || bData?.state === "planting") return;
      const bVec = parseVector(bData?.position);
      if (!bVec) return;
      const bPos = worldToCanvas(bVec.x, bVec.y);
      if (!isOnActiveLayer(bVec.z)) return;

      const isPlanted = bData!.state === "planted" || bData!.state === "defusing";
      const iconKey = isPlanted ? "bomb_planted" : "bomb";
      const icon = iconImages.current[iconKey];
      const bombSize = isPlanted ? BOMB_PLANTED_ICON_SIZE : BOMB_ICON_SIZE;

      drawAt(bPos, () => {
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
    };

    const draw = (now: number) => {
      const dt = (now - lastFrameTime.current) / 1000;
      lastFrameTime.current = now;

      const { allPlayers: players, bomb: bData, grenades: gData, settings: conf, spectatingId: specId, blast: showBlast, zoom: closer } =
        stateRef.current;
      const timestamp = Date.now();
      const ctColor = conf.ct_color || "#3b82f6";
      const tColor = conf.t_color || "#f97316";

      // Detect when a grenade disappears to trigger explosion effect
      Object.entries(prevGrenades.current || {}).forEach(([gid, prevG]) => {
        if ((!gData || !gData[gid]) && (prevG.type === "flashbang" || prevG.type === "frag")) {
          const gVec = parseVector(prevG.position);
          if (!explosions.current.has(gid) && gVec) {
            const gp = worldToCanvas(gVec.x, gVec.y);
            explosions.current.set(gid, {
              x: gp.x,
              y: gp.y,
              z: gVec.z,
              startTime: timestamp,
              type: prevG.type,
            });
          }
        }
      });

      // 1. Interpolate player positions
      Object.entries(players).forEach(([id, p]) => {
        const isAlive = p.state?.health > 0;
        if (!isAlive) {
          if (renderState.current[id]) {
            deathMarkers.current.set(id, {
              x: renderState.current[id].x,
              y: renderState.current[id].y,
              z: renderState.current[id].z,
              team: p.team,
              time: timestamp,
            });
            delete renderState.current[id];
          }
          return;
        }

        const pVec = parseVector(p.position);
        if (!pVec) return;
        const targetPos = worldToCanvas(pVec.x, pVec.y);
        const fVec = parseVector(p.forward) ?? { x: 1, y: 0, z: 0 };
        const targetYaw = Math.atan2(-fVec.y, fVec.x);

        if (!renderState.current[id]) {
          renderState.current[id] = {
            x: targetPos.x,
            y: targetPos.y,
            z: pVec.z,
            yaw: targetYaw,
            color: p.team === "CT" ? ctColor : tColor,
            id,
            team: p.team,
          };
        } else {
          const curr = renderState.current[id];
          let dYaw = targetYaw - curr.yaw;
          if (dYaw > Math.PI) dYaw -= Math.PI * 2;
          if (dYaw < -Math.PI) dYaw += Math.PI * 2;

          const lerpVal = 1 - Math.exp(-LERP_SPEED * dt);
          renderState.current[id] = {
            ...curr,
            x: curr.x + (targetPos.x - curr.x) * lerpVal,
            y: curr.y + (targetPos.y - curr.y) * lerpVal,
            z: pVec.z,
            yaw: curr.yaw + dYaw * lerpVal,
            color: p.team === "CT" ? ctColor : tColor,
          };
        }
      });

      // 2. Determine which layer to show
      const spec = specId ? renderState.current[specId] : Object.values(renderState.current)[0];
      const isViewingLower = !!(splitZ !== null && images.current.lower && (spec?.z ?? 9999) < splitZ);
      const activeRadar = isViewingLower ? images.current.lower : images.current.upper;

      const isOnActiveLayer = (z: number) => {
        if (splitZ === null) return true;
        return isViewingLower === (z < splitZ);
      };

      // 3. Go closer while the bomb is planted
      const onPicture = (p: { x: number; y: number }) => ({ x: fit.x * RADAR_SIZE + p.x * fit.scale, y: fit.y * RADAR_SIZE + p.y * fit.scale });
      const bombVec = closer ? parseVector(bData?.position) : null;
      const target = bombVec
        ? bombView(onPicture(worldToCanvas(bombVec.x, bombVec.y)), Object.values(renderState.current).map(onPicture), RADAR_SIZE, ZOOM_MARGIN * fit.scale)
        : wholeRadar(RADAR_SIZE);
      view.current = easeView(view.current, target, 1 - Math.exp(-ZOOM_SPEED * dt));
      const { x: viewX, y: viewY, span } = view.current;

      // 4. Draw everything
      ctx.clearRect(0, 0, RADAR_SIZE, RADAR_SIZE);
      ctx.save();
      ctx.scale(RADAR_SIZE / span, RADAR_SIZE / span);
      ctx.translate(span / 2 - viewX, span / 2 - viewY);
      ctx.translate(fit.x * RADAR_SIZE, fit.y * RADAR_SIZE);
      ctx.scale(fit.scale, fit.scale);
      drawBackground(activeRadar);
      drawGrenades(gData, isOnActiveLayer);
      drawExplosions(gData, isOnActiveLayer, timestamp);
      drawDeathMarkers(isOnActiveLayer, timestamp, ctColor, tColor);
      // Below the players, so it never covers the number of who stands on it.
      drawBomb(bData, isOnActiveLayer);
      drawPlayers(players, isOnActiveLayer, specId, showBlast);
      ctx.restore();

      // 5. Update previous state
      prevGrenades.current = gData || {};

      frameId = requestAnimationFrame(draw);
    };

    frameId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frameId);
  }, [imgLoaded, mapData, splitZ, theme]);

  return (
    <div className="bg-[#495057]/45 backdrop-blur-sm flex"
      style={themed ? {backgroundColor: readPalette(theme).Background} : undefined}>
      <canvas
        ref={canvasRef}
        width={RADAR_SIZE}
        height={RADAR_SIZE}
        style={{ width: "100%", height: "100%" }}
      />
    </div>
  );
});
