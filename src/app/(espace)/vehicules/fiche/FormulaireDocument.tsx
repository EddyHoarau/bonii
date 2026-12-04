"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { IconeAjouter } from "@/lib/icones";
import { reduire } from "@/lib/images";
import { TAILLE_MAX_DOCUMENT, TYPES_DOCUMENT } from "@/lib/documents";
import { preparerDepot } from "../actions";

/** Dépose un PDF ou une photo. Une photo lourde est réduite sur l'appareil avant l'envoi (texte encore lisible).
 *  Le fichier part tout droit au stockage, à l'adresse signée préparée par le serveur. */
export function FormulaireDocument({ vehiculeId }: { vehiculeId: string }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const envoyer = (form: FormData) => demarrer(async () => {
    setMessage(null);
    let f = form.get("fichier");
    if (f instanceof File && f.type.startsWith("image/") && f.size > 1_500_000) {
      try {
        const b = await reduire(f, 2400);
        f = new File([b], f.name.replace(/\.[^.]*$/, "") + ".jpg", { type: "image/jpeg" });
      } catch { /* photo illisible ici : on envoie l'originale, le serveur dira si elle est trop lourde */ }
    }
    if (!(f instanceof File) || f.size === 0) return setMessage({ ok: false, texte: "Choisissez un fichier." });
    if (f.size > TAILLE_MAX_DOCUMENT) return setMessage({ ok: false, texte: "Le fichier dépasse 5 Mo. Envoyez une photo ou un PDF plus léger." });
    // Un numéro par envoi, dans le nom du fichier : un envoi rejoué ne crée pas de doublon.
    const p = await preparerDepot(vehiculeId, { name: f.name, size: f.size, type: f.type }, crypto.randomUUID());
    if ("erreur" in p) return setMessage({ ok: false, texte: p.erreur });
    const r = await fetch(p.url, { method: "PUT", headers: { "content-type": f.type, "x-upsert": "false" }, body: f }).catch(() => null);
    if (!r?.ok) return setMessage({ ok: false, texte: r ? "Dépôt refusé par le stockage (" + r.status + "). Réessayez." : "Dépôt impossible : vérifiez la connexion et réessayez." });
    setMessage({ ok: true, texte: "« " + p.nom + " » est déposé." });
    router.refresh();
  });
  return (
    <form action={envoyer} className="stack-form">
      <div className="fields">
        <div className="field large">
          <label htmlFor="doc-fichier">Licence, carte grise, attestation d&apos;assurance…</label>
          <div className="box"><input id="doc-fichier" name="fichier" type="file" required accept={TYPES_DOCUMENT.join(",")} /></div>
          <span className="hint">PDF ou photo, 5 Mo au plus. Seul le dirigeant y a accès.</span>
        </div>
      </div>
      <div className="actions">
        <button type="submit" className="principal" disabled={enCours}><IconeAjouter />{enCours ? "Envoi…" : "Déposer ce document"}</button>
        {message && <p className={message.ok ? "note" : "alerte"} role="status">{message.texte}</p>}
      </div>
    </form>
  );
}
