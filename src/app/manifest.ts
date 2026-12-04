import type { MetadataRoute } from "next";

/** Bonii s'installe comme une application : nécessaire sur iPhone pour recevoir les notifications. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Bonii",
    short_name: "Bonii",
    description: "Tournées, véhicules et équipe, sur le téléphone.",
    lang: "fr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f5f4fa",
    theme_color: "#1d1638",
    icons: [
      { src: "/icone-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icone-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icone-masque-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
