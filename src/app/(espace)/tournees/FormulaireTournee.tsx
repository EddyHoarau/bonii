"use client";

import { useActionState, useState } from "react";
import { IconeAjouter } from "@/lib/icones";
import { creerTournee } from "./actions";

export function FormulaireTournee({ aujourdhui, depart }: { aujourdhui: string; depart: string }) {
  const [etat, action, enCours] = useActionState(creerTournee, null);
  // Un numéro par envoi : si Next renvoie le formulaire au retour du réseau, la base refuse une seconde tournée.
  const envoyer = (form: FormData) => { form.set("envoi", crypto.randomUUID()); action(form); };
  const v = (cle: string, defaut: string) => etat?.saisie[cle] ?? defaut;
  const [mode, setMode] = useState(v("arrivee_mode", "depart"));
  return (
    <form action={envoyer} className="stack-form">
      {/* Adresses déjà signalées comme douteuses : un second envoi sans changement vaut confirmation. */}
      <input type="hidden" name="confirme" value={etat?.saisie.confirme ?? ""} />
      <div className="fields">
        <div className="field">
          <label htmlFor="to-nom">Nom</label>
          <div className="box"><input id="to-nom" name="nom" required maxLength={200} placeholder="Nancy centre" defaultValue={v("nom", "")} /></div>
        </div>
        <div className="field">
          <label htmlFor="to-jour">Date</label>
          <div className="box"><input id="to-jour" name="jour" type="date" required defaultValue={v("jour", aujourdhui)} /></div>
        </div>
        <div className="field">
          <label htmlFor="to-heure">Heure de départ</label>
          <div className="box"><input id="to-heure" name="heure_depart" type="time" required defaultValue={v("heure_depart", "08:00")} /></div>
        </div>
        <div className="field">
          <label htmlFor="to-minutes">Temps par colis</label>
          <div className="box"><input id="to-minutes" name="minutes_par_colis" type="number" inputMode="decimal" min={0} max={120} step={0.5} required defaultValue={v("minutes_par_colis", "1.5")} /><span>min</span></div>
        </div>
        <div className="field large">
          <label htmlFor="to-depart">Adresse de départ</label>
          <div className="box"><input id="to-depart" name="depart" required maxLength={300} placeholder="12 rue Saint-Dizier 54000 Nancy" defaultValue={v("depart", depart)} /></div>
          <span className="hint">Votre agence, un client ou tout autre lieu.</span>
        </div>
        <div className="field">
          <label htmlFor="to-mode">Fin de la tournée</label>
          <div className="box">
            <select id="to-mode" name="arrivee_mode" value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="depart">Retour au départ</option>
              <option value="adresse">Autre adresse</option>
              <option value="dernier">Au dernier arrêt</option>
            </select>
          </div>
        </div>
        {mode === "adresse" && (
          <div className="field large">
            <label htmlFor="to-arrivee">Adresse d&apos;arrivée</label>
            <div className="box"><input id="to-arrivee" name="arrivee" required maxLength={300} placeholder="8 place Stanislas 54000 Nancy" defaultValue={v("arrivee", "")} /></div>
          </div>
        )}
      </div>
      <div className="actions">
        <button type="submit" className="principal" disabled={enCours}><IconeAjouter />{enCours ? "Création…" : "Créer la tournée"}</button>
        {etat && <p className={etat.ok ? "note" : "alerte"} role="status">{etat.message}</p>}
      </div>
    </form>
  );
}
