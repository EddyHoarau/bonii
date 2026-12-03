"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Redemande les données de la page au serveur toutes les 20 secondes tant qu'elle est visible, et dès qu'on y revient.
 * Ce qui est tapé, ouvert ou défilé reste en place. shortcut: jusqu'à 20 s de délai ; passer à Supabase Realtime si ça gêne.
 */
export function ActualisationAuto() {
  const router = useRouter();
  useEffect(() => {
    const actualiser = () => { if (document.visibilityState === "visible") router.refresh(); };
    const minuterie = setInterval(actualiser, 20_000);
    document.addEventListener("visibilitychange", actualiser);
    return () => { clearInterval(minuterie); document.removeEventListener("visibilitychange", actualiser); };
  }, [router]);
  return null;
}
