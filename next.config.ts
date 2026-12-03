import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Photos d'étiquettes envoyées pour lecture (lot 2) : jusqu'à 6 photos réduites par le navigateur.
  // useOffline : sans réseau, pages, mises à jour et envois attendent le retour du réseau au lieu d'échouer
  // (le chauffeur traverse des zones blanches). Option expérimentale de Next 16.
  experimental: { serverActions: { bodySizeLimit: "6mb" }, useOffline: true },
};

export default nextConfig;
