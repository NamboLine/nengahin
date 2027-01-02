import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "NengahIn — Pusat Resolusi Sengketa",
    short_name: "NengahIn",
    description:
      "Agen AI menyelidiki bukti sengketa pembeli dan penjual, lalu moderator manusia yang memutuskan.",
    lang: "id",
    start_url: "/login",
    scope: "/",
    display: "standalone",
    background_color: "#F8FAFC",
    theme_color: "#0B3D78",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
