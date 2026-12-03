"use client";

import { useState, useTransition } from "react";
import { cocherArret } from "@/app/(espace)/tournees/actions";
import { IconeFait, IconeRetablir } from "@/lib/icones";

/** « Livré » sur un arrêt, ou « Annuler » s'il l'est déjà. Prévient si le réseau manque. */
export function BoutonLivre({ arretId, livre, numero }: { arretId: string; livre: boolean; numero: number }) {
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const envoyer = () => demarrer(async () => {
    setErreur(null);
    try {
      const r = await cocherArret(arretId, !livre);
      if (!r.ok) setErreur(r.message);
    } catch {
      setErreur("Pas de réseau : rien n'est enregistré. Réessayez dans un instant.");
    }
  });
  return (
    <>
      <button type="button" className={livre ? "discret" : "livrer"} onClick={envoyer} disabled={enCours}
        aria-label={(livre ? "Annuler la livraison, arrêt " : "Livré, arrêt ") + numero}>
        {livre ? <IconeRetablir /> : <IconeFait />}{enCours ? "Envoi…" : livre ? "Annuler" : "Livré"}
      </button>
      {erreur && <p className="alerte" role="alert">{erreur}</p>}
    </>
  );
}
