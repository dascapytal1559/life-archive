// MapLibre GL, loaded the first time a map is drawn (a page that draws none never loads it), its worker from this
// server's own copy of the package. A module's page takes it from sdk/viewer.ts, with the basemap (basemap.ts).

type MapLibre = typeof import("maplibre-gl");

let loading: Promise<MapLibre> | null = null;

/** MapLibre, loaded once. */
export function loadMapLibre(): Promise<MapLibre> {
  loading ??= Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl-worker.mjs?url"), import("maplibre-gl/dist/maplibre-gl.css")]).then(([maplibre, worker]) => {
    maplibre.setWorkerUrl(worker.default);
    return maplibre;
  });
  loading.catch(() => (loading = null));
  return loading;
}
