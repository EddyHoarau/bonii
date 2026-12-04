"use client";

import { useActionState } from "react";
import { IconeAjouter } from "@/lib/icones";
import { TYPES_CARNET } from "@/lib/vehicules";
import { ajouterAuCarnet } from "../actions";

/** Une ligne de carnet de bord : relevé du compteur ou intervention, avec date, kilométrage et coût. */
export function FormulaireCarnet({ vehiculeId, aujourdhui }: { vehiculeId: string; aujourdhui: string }) {
  const [etat, action, enCours] = useActionState(ajouterAuCarnet, null);
  // Un numéro par envoi : si Next renvoie la ligne au retour du réseau, la base refuse le doublon.
  const envoyer = (form: FormData) => { form.set("envoi", crypto.randomUUID()); action(form); };
  const v = (cle: string, defaut = "") => etat?.saisie[cle] ?? defaut;
  return (
    <form action={envoyer} className="stack-form">
      <input type="hidden" name="vehicule" value={vehiculeId} />
      <div className="fields">
        <div className="field">
          <label htmlFor="cb-type">Quoi</label>
          <div className="box">
            <select id="cb-type" name="type" defaultValue={v("type", "releve")}>
              {TYPES_CARNET.map(([cle, libelle]) => <option key={cle} value={cle}>{libelle}</option>)}
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="cb-le">Date</label>
          <div className="box"><input id="cb-le" name="le" type="date" required max={aujourdhui} defaultValue={v("le", aujourdhui)} /></div>
        </div>
        <div className="field">
          <label htmlFor="cb-km">Compteur</label>
          <div className="box"><input id="cb-km" name="km" type="number" inputMode="numeric" min={0} step={1} defaultValue={v("km")} /><span>km</span></div>
        </div>
        <div className="field">
          <label htmlFor="cb-cout">Coût</label>
          <div className="box"><input id="cb-cout" name="cout" type="number" inputMode="decimal" min={0} step={0.01} defaultValue={v("cout")} /><span>€</span></div>
        </div>
        <div className="field large">
          <label htmlFor="cb-note">Commentaire</label>
          <div className="box"><input id="cb-note" name="note" maxLength={1000} placeholder="Garage, pièces changées…" defaultValue={v("note")} /></div>
        </div>
      </div>
      <div className="actions">
        <button type="submit" className="principal" disabled={enCours}><IconeAjouter />{enCours ? "Enregistrement…" : "Noter dans le carnet"}</button>
        {etat && <p className={etat.ok ? "note" : "alerte"} role="status">{etat.message}</p>}
      </div>
    </form>
  );
}
