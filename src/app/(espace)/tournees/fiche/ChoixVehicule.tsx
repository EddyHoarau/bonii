"use client";

import { affecterVehicule } from "../actions";

/** Le véhicule de la tournée s'enregistre dès qu'on le change. Le chauffeur le retrouve choisi quand il signale un problème. */
export function ChoixVehicule({ tourneeId, vehiculeId, vehicules }: { tourneeId: string; vehiculeId: string | null; vehicules: { id: string; nom: string }[] }) {
  return (
    <form action={affecterVehicule} className="field choix-vehicule">
      <input type="hidden" name="id" value={tourneeId} />
      <label htmlFor="to-vehicule">Véhicule</label>
      <div className="box">
        <select id="to-vehicule" name="vehicule" defaultValue={vehiculeId ?? ""} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
          <option value="">Pas encore choisi</option>
          {vehicules.map((v) => <option key={v.id} value={v.id}>{v.nom}</option>)}
        </select>
      </div>
    </form>
  );
}
