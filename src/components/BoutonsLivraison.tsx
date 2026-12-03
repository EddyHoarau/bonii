"use client";

import { useState, useTransition } from "react";
import { marquerArret } from "@/app/(espace)/tournees/actions";
import { IconeFait, IconeFermer, IconeRetablir } from "@/lib/icones";
import type { EtatLivraison } from "@/lib/tournees";

/** « Livré » et « Absent » sur un arrêt à livrer, « Annuler » sinon. Sans réseau, l'envoi attend son retour (mode offline de Next). */
export function BoutonsLivraison({ arretId, etat, numero }: { arretId: string; etat: EtatLivraison; numero: number }) {
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const envoyer = (nouvel: EtatLivraison) => demarrer(async () => {
    setErreur(null);
    try {
      const r = await marquerArret(arretId, nouvel);
      if (!r.ok) setErreur(r.message);
    } catch {
      setErreur("Envoi impossible : rien n'est enregistré. Réessayez dans un instant.");
    }
  });
  return (
    <>
      {etat === "a_livrer" ? (
        <>
          <button type="button" className="livrer" onClick={() => envoyer("livre")} disabled={enCours} aria-label={"Livré, arrêt " + numero}>
            <IconeFait />{enCours ? "Envoi…" : "Livré"}
          </button>
          <button type="button" className="discret absent" onClick={() => envoyer("absent")} disabled={enCours} aria-label={"Absent, personne pour réceptionner, arrêt " + numero}>
            <IconeFermer />Absent
          </button>
        </>
      ) : (
        <button type="button" className="discret" onClick={() => envoyer("a_livrer")} disabled={enCours}
          aria-label={(etat === "livre" ? "Annuler la livraison, arrêt " : "Annuler l'absence, arrêt ") + numero}>
          <IconeRetablir />{enCours ? "Envoi…" : "Annuler"}
        </button>
      )}
      {erreur && <p className="alerte" role="alert">{erreur}</p>}
    </>
  );
}
