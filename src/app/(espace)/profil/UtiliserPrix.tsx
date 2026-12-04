"use client";

import { useState } from "react";

/** Reporte le prix du jour dans la case « Gazole hors taxe » ; rien n'est enregistré sans « Enregistrer mes coûts ». */
export function UtiliserPrix({ ht }: { ht: number }) {
  const [fait, setFait] = useState(false);
  const reporter = () => {
    const champ = document.getElementById("pf-gazole") as HTMLInputElement | null;
    if (!champ) return;
    champ.value = String(ht);
    champ.focus();
    setFait(true);
  };
  return (
    <div className="actions">
      <button type="button" className="discret" onClick={reporter}>Utiliser ce prix</button>
      {fait && <span className="note" role="status">Reporté. Enregistrez vos coûts pour le garder.</span>}
    </div>
  );
}
