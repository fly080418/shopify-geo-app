type Extension = { type: string; activations?: {target: string; handle?: string; status?: string}[] };
export function geoStatus(extensions: Extension[]) {
  const embeds = extensions.filter(x => x.type === "theme_app_extension")
    .flatMap(x => x.activations ?? []).filter(a => a.handle === "geo_schema" && a.target === "head");
  if (embeds.length !== 1) return "unknown";
  switch (embeds[0].status) {
    case "active": return "active";
    case "available": return "off";
    case "unavailable": return "unavailable";
    default: return "unknown";
  }
}
