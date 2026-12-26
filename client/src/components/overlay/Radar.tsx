import { memo, useEffect, useRef, useState } from "react";
import { imageUrl } from "../../config";
import { RADAR_SIZE, RadarRenderer, type RadarMap, type RadarState } from "./radarRenderer";
import { radarFit, radarKey, radarUrl, readPalette } from "./radarTheme";

type RadarProps = RadarState & { mapData: RadarMap };

export default memo(function RadarCanvas({ allPlayers, grenades, mapData, bomb, settings, spectatingId, blast = false, zoom = false }: RadarProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [imgLoaded, setImgLoaded] = useState(false);
  // It draws on its own, so new game data does not render this component more than needed.
  const [renderer] = useState(() => new RadarRenderer({ allPlayers, bomb, grenades, settings, spectatingId, blast, zoom }));

  useEffect(() => {
    renderer.update({ allPlayers, bomb, grenades, settings, spectatingId, blast, zoom });
  }, [renderer, allPlayers, bomb, grenades, settings, spectatingId, blast, zoom]);
  useEffect(() => renderer.loadIcons(), [renderer]);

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
      renderer.images = { upper: up, lower: low };
      setImgLoaded(true);
    });
    return () => {active = false;};
  }, [mapData.radar_url, mapData.radar_lower_url, renderer, themed, theme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imgLoaded) return;
    const fit = radarFit(radarKey(mapData.radar_url), readPalette(theme).padding);
    return renderer.start(canvas, { map: mapData, fit });
  }, [renderer, imgLoaded, mapData, theme]);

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
