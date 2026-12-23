// Web Mercator, the projection of map tiles: at zoom z the world is a square of 256 · 2^z pixels.
const TILE = 256;
export const [MIN_ZOOM, MAX_ZOOM] = [2, 19];
export type LatLon = { lat: number; lon: number };
/** A pin or a favorite. */
export type MapPlace = LatLon & { name: string; detail: string };

const LIMIT = 85.0511;
const worldSize = (zoom: number) => TILE * 2 ** zoom;
export function toPixels({ lat, lon }: LatLon, zoom: number): { x: number; y: number } {
  const size = worldSize(zoom);
  const sin = Math.sin((Math.min(LIMIT, Math.max(-LIMIT, lat)) * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * size, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size };
}
export function toLatLon(x: number, y: number, zoom: number): LatLon {
  const size = worldSize(zoom);
  const lon = (((((x / size) * 360) % 360) + 360) % 360) - 180;
  return { lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI, lon };
}

export type Tile = { key: string; url: string; left: number; top: number };
/** The tiles that cover a view of w × h pixels around `center`, and only those. */
export function tilesFor(center: LatLon, zoom: number, w: number, h: number): Tile[] {
  const middle = toPixels(center, zoom);
  const [left, top] = [middle.x - w / 2, middle.y - h / 2];
  const count = 2 ** zoom;
  const tiles: Tile[] = [];
  for (let y = Math.max(0, Math.floor(top / TILE)); y < count && y * TILE < top + h; y++)
    for (let x = Math.floor(left / TILE); x * TILE < left + w; x++) {
      const column = ((x % count) + count) % count; // the world repeats to the left and right
      tiles.push({
        key: `${zoom}/${x}/${y}`,
        url: `https://tile.openstreetmap.org/${zoom}/${column}/${y}.png`,
        left: Math.round(x * TILE - left),
        top: Math.round(y * TILE - top),
      });
    }
  return tiles;
}

/** A round length and its width in pixels for the scale bar, at most `most` pixels wide. */
export function scaleBar({ lat }: LatLon, zoom: number, most = 110): { label: string; width: number } {
  const metersPerPixel = (40_075_016.686 * Math.cos((lat * Math.PI) / 180)) / worldSize(zoom);
  const longest = metersPerPixel * most;
  const power = 10 ** Math.floor(Math.log10(longest));
  const meters = [5, 2, 1].map((step) => step * power).find((length) => length <= longest) ?? power;
  return { label: meters >= 1000 ? `${meters / 1000} km` : `${meters} m`, width: meters / metersPerPixel };
}

export const formatPosition = ({ lat, lon }: LatLon) =>
  `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? "S" : "N"}, ${Math.abs(lon).toFixed(4)}° ${lon < 0 ? "W" : "E"}`;
