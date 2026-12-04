"use client";

import { startTransition, useActionState, useState, useTransition } from "react";
import { IconeAjouter } from "@/lib/icones";
import { reduire } from "@/lib/images";
import { TAILLE_MAX_DOCUMENT, TYPES_DOCUMENT } from "@/lib/documents";
import { deposerDocument } from "../actions";

/** Dépose un PDF ou une photo. Une photo lourde est réduite sur l'appareil avant l'envoi (texte encore lisible). */
export function FormulaireDocument({ vehiculeId }: { vehiculeId: string }) {
  const [etat, action, enCours] = useActionState(deposerDocument, null);
  const [prepare, preparer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const envoyer = (form: FormData) => preparer(async () => {
    setErreur(null);
    const f = form.get("fichier");
    if (f instanceof File && f.type.startsWith("image/") && f.size > 1_500_000) {
      try {
        const b = await reduire(f, 2400);
        form.set("fichier", new File([b], f.name.replace(/\.[^.]*$/, "") + ".jpg", { type: "image/jpeg" }));
      } catch { /* photo illisible ici : on envoie l'originale, le serveur dira si elle est trop lourde */ }
    }
    const g = form.get("fichier");
    if (g instanceof File && g.size > TAILLE_MAX_DOCUMENT) { setErreur("Le fichier dépasse 5 Mo. Envoyez une photo ou un PDF plus léger."); return; }
    // Un numéro par envoi : si Next renvoie le dépôt au retour du réseau, il retombe sur le même fichier.
    form.set("envoi", crypto.randomUUID());
    startTransition(() => action(form));
  });
  const message = erreur ? { ok: false, texte: erreur } : etat && { ok: etat.ok, texte: etat.message };
  return (
    <form action={envoyer} className="stack-form">
      <input type="hidden" name="vehicule" value={vehiculeId} />
      <div className="fields">
        <div className="field large">
          <label htmlFor="doc-fichier">Licence, carte grise, attestation d&apos;assurance…</label>
          <div className="box"><input id="doc-fichier" name="fichier" type="file" required accept={TYPES_DOCUMENT.join(",")} /></div>
          <span className="hint">PDF ou photo, 5 Mo au plus. Seul le dirigeant y a accès.</span>
        </div>
      </div>
      <div className="actions">
        <button type="submit" className="principal" disabled={enCours || prepare}><IconeAjouter />{enCours || prepare ? "Envoi…" : "Déposer ce document"}</button>
        {message && <p className={message.ok ? "note" : "alerte"} role="status">{message.texte}</p>}
      </div>
    </form>
  );
}
