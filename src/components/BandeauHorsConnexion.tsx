"use client";

import { useOffline } from "next/offline";

/** Sans réseau, Next garde chaque envoi en attente et le renvoie au retour du réseau (experimental.useOffline) : on le dit. */
export function BandeauHorsConnexion() {
  const horsConnexion = useOffline();
  return (
    <p className="hors-connexion" role="status" hidden={!horsConnexion}>
      Hors connexion. Ce que vous envoyez partira dès le retour du réseau.
    </p>
  );
}
