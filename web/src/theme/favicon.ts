const IMAGE_TYPES: Record<string, string> = { png: "image/png", svg: "image/svg+xml", webp: "image/webp" };

function imageType(src: string): string {
  return IMAGE_TYPES[src.split(".").pop() ?? ""] ?? "image/png";
}

/** Points the tab icon at a tenant's own brand image instead of the shared one in index.html. */
export function setFavicon(src: string, doc: Document = document): void {
  const link = doc.querySelector<HTMLLinkElement>('link[rel="icon"]') ?? doc.head.appendChild(Object.assign(doc.createElement("link"), { rel: "icon" }));
  link.type = imageType(src);
  link.href = src;
}
