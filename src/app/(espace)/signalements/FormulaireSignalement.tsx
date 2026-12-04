"use client";

import { startTransition, useActionState, useState, useTransition } from "react";
import { IconeEnvoyer } from "@/lib/icones";
import { reduire } from "@/lib/images";
import { MAX_PHOTOS_SIGNALEMENT, POINTS_CONTROLE, TAILLE_MAX_PHOTO, TYPES_PROBLEME, URGENCES } from "@/lib/signalements";
import { envoyerSignalement } from "./actions";

type Vehicule = { id: string; nom: string; immatriculation: string | null };

/** Choix en gros boutons : un geste par choix, au pouce. */
function Choix({ nom, legende, options, valeur }: { nom: string; legende: string; options: readonly (readonly [string, string])[]; valeur?: string }) {
  return (
    <fieldset className="segments">
      <legend>{legende}</legend>
      <div className="options">
        {options.map(([v, l]) => (
          <label key={v}><input type="radio" name={nom} value={v} required defaultChecked={valeur === v} />{l}</label>
        ))}
      </div>
    </fieldset>
  );
}

/** Signaler un problème ou rendre un contrôle visuel. Le véhicule est celui de la tournée du jour, s'il est connu. */
export function FormulaireSignalement({ vehicules, vehiculeDuJour }: { vehicules: Vehicule[]; vehiculeDuJour: string | null }) {
  const [mode, setMode] = useState<"probleme" | "controle">("probleme");
  const [etat, action, enCours] = useActionState(envoyerSignalement, null);
  const [prepare, preparer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const [nbPhotos, setNbPhotos] = useState(0);

  // Les photos sont réduites sur le téléphone : l'envoi reste léger, même avec peu de réseau.
  const envoyer = (form: FormData) => preparer(async () => {
    setErreur(null);
    const brutes = form.getAll("photos").filter((p): p is File => p instanceof File && p.size > 0);
    if (brutes.length > MAX_PHOTOS_SIGNALEMENT) { setErreur("Choisissez " + MAX_PHOTOS_SIGNALEMENT + " photos au plus."); return; }
    form.delete("photos");
    for (const f of brutes) {
      try {
        let b = await reduire(f, 1280);
        if (b.size > TAILLE_MAX_PHOTO) b = await reduire(f, 960);
        form.append("photos", new File([b], "photo.jpg", { type: "image/jpeg" }));
      } catch { setErreur("Une photo n'a pas pu être lue. Reprenez-la ou choisissez-en une autre."); return; }
    }
    // Un numéro par envoi : si Next renvoie le signalement au retour du réseau, la base refuse le doublon.
    form.set("envoi", crypto.randomUUID());
    startTransition(() => action(form));
  });

  const occupe = enCours || prepare;
  const message = erreur ? { ok: false, texte: erreur } : etat && { ok: etat.ok, texte: etat.message };
  const saisie = etat?.ok === false ? etat.saisie : undefined;
  if (vehicules.length === 0) return <p className="note vide">Aucun véhicule n&apos;est enregistré. Demandez à votre dirigeant de l&apos;ajouter dans Bonii.</p>;

  return (
    <>
      <div className="segments onglets" role="group" aria-label="Que voulez-vous faire ?">
        <div className="options">
          <button type="button" aria-pressed={mode === "probleme"} onClick={() => setMode("probleme")}>Signaler un problème</button>
          <button type="button" aria-pressed={mode === "controle"} onClick={() => setMode("controle")}>Contrôle visuel</button>
        </div>
      </div>
      <form action={envoyer} className="stack-form" key={mode}>
        <div className="fields">
          <div className="field">
            <label htmlFor="si-vehicule">Véhicule</label>
            <div className="box">
              <select id="si-vehicule" name="vehicule" required defaultValue={etat?.saisie.vehicule || vehiculeDuJour || ""}>
                <option value="" disabled>Choisissez</option>
                {vehicules.map((v) => <option key={v.id} value={v.id}>{v.nom}{v.immatriculation ? " (" + v.immatriculation + ")" : ""}</option>)}
              </select>
            </div>
          </div>
          {mode === "controle" && (
            <div className="field">
              <label htmlFor="si-km">Compteur</label>
              <div className="box"><input id="si-km" name="km" inputMode="numeric" placeholder="124 500" defaultValue={saisie?.km} /><span>km</span></div>
            </div>
          )}
        </div>

        {mode === "probleme" ? (
          <>
            <Choix nom="type" legende="Quel problème ?" options={TYPES_PROBLEME} valeur={saisie?.type} />
            <Choix nom="urgence" legende="Urgence" options={URGENCES} valeur={saisie?.urgence} />
          </>
        ) : (
          <>
            <input type="hidden" name="type" value="controle" />
            {POINTS_CONTROLE.map(([p, l]) => <Choix key={p} nom={p} legende={l} options={[["ok", "OK"], ["probleme", "Problème"]]} valeur={saisie?.[p]} />)}
          </>
        )}

        <div className="fields">
          <div className="field large">
            <label htmlFor="si-photos">Photos ({MAX_PHOTOS_SIGNALEMENT} au plus)</label>
            <div className="box"><input id="si-photos" name="photos" type="file" accept="image/*" multiple onChange={(e) => setNbPhotos(e.currentTarget.files?.length ?? 0)} /></div>
            <span className="hint">{nbPhotos > MAX_PHOTOS_SIGNALEMENT ? "Trop de photos : gardez-en " + MAX_PHOTOS_SIGNALEMENT + "." : nbPhotos ? nbPhotos + (nbPhotos > 1 ? " photos choisies." : " photo choisie.") : mode === "controle" ? "Une photo si un point pose problème." : "Prenez le problème en photo."}</span>
          </div>
          <div className="field large">
            <label htmlFor="si-note">Commentaire</label>
            <div className="box"><textarea id="si-note" name="note" rows={3} maxLength={1000} defaultValue={saisie?.note} placeholder={mode === "controle" ? "Rayure portière arrière droite" : "Voyant moteur allumé depuis ce matin"} /></div>
            <span className="hint">Pour dicter, touchez le micro du clavier de votre téléphone.</span>
          </div>
        </div>

        <div className="actions">
          <button type="submit" className="principal" disabled={occupe}><IconeEnvoyer />{occupe ? "Envoi…" : mode === "controle" ? "Enregistrer le contrôle" : "Envoyer le signalement"}</button>
          {message && <p className={message.ok ? "note" : "alerte"} role="status">{message.texte}</p>}
        </div>
      </form>
    </>
  );
}
