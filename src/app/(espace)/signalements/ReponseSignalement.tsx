"use client";

import { useState, useTransition } from "react";
import { IconeEnvoyer } from "@/lib/icones";
import { repondreSignalement } from "./actions";

/** Réponse du dirigeant au chauffeur : elle part dans son fil de messages. */
export function ReponseSignalement({ id }: { id: string }) {
  const [enCours, demarrer] = useTransition();
  const [resultat, setResultat] = useState<boolean | null>(null);
  // Un numéro par envoi : si Next renvoie la réponse au retour du réseau, la base refuse le doublon.
  const envoyer = (form: FormData) => demarrer(async () => {
    form.set("envoi", crypto.randomUUID());
    setResultat(await repondreSignalement(form));
  });
  return (
    <details className="reglages">
      <summary>Répondre au chauffeur</summary>
      <form action={envoyer} className="stack-form">
        <input type="hidden" name="id" value={id} />
        <div className="box"><textarea name="texte" rows={2} required maxLength={1500} aria-label="Réponse au chauffeur" placeholder="Garage demain à 8 h, prenez l'autre véhicule." /></div>
        <div className="actions">
          <button type="submit" disabled={enCours}><IconeEnvoyer />{enCours ? "Envoi…" : "Envoyer"}</button>
          {resultat !== null && <p className={resultat ? "note" : "alerte"} role="status">{resultat ? "Réponse envoyée dans ses messages." : "Envoi impossible. Rechargez la page et réessayez."}</p>}
        </div>
      </form>
    </details>
  );
}
