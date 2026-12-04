"use client";

import { seDeconnecter } from "@/app/connexion/actions";
import { IconeSortie } from "@/lib/icones";

/** Avant de sortir, le téléphone se désabonne des notifications : elles étaient celles de la personne qui part. */
async function quitter(form: FormData) {
  try {
    const abonnement = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();
    if (abonnement) {
      form.set("abonnement", abonnement.endpoint);
      await abonnement.unsubscribe();
    }
  } catch { /* rien à retirer sur ce navigateur */ }
  await seDeconnecter(form);
}

/** `compact` : icône seule (colonne du menu), avec son nom pour les lecteurs d'écran. */
export function BoutonDeconnexion({ compact = false }: { compact?: boolean }) {
  return (
    <form action={quitter}>
      {compact
        ? <button type="submit" className="rail-bouton" aria-label="Se déconnecter" title="Se déconnecter"><IconeSortie size={22} /></button>
        : <button type="submit" className="discret"><IconeSortie />Se déconnecter</button>}
    </form>
  );
}
