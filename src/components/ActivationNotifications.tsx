"use client";

import { useEffect, useState } from "react";
import { abonner } from "@/app/(espace)/notifications/actions";

const CLE = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const PLUS_TARD = "bonii-notifications-plus-tard", ENREGISTRE = "bonii-notifications-envoye";
const ecarte = () => Date.now() - Number(localStorage.getItem(PLUS_TARD) ?? 0) < 7 * 86_400_000;

/** Clé publique VAPID (base64 « url ») en octets, comme l'attend pushManager.subscribe. */
function octets(base64: string) {
  const brut = atob((base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(brut, (c) => c.charCodeAt(0));
}

/** Abonne ce navigateur et l'enregistre pour la personne connectée (une fois par session du navigateur). */
async function abonnerCeTelephone(cle: string) {
  const enregistrement = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  await navigator.serviceWorker.ready;
  const abonnement = (await enregistrement.pushManager.getSubscription())
    ?? await enregistrement.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: octets(cle) });
  if (sessionStorage.getItem(ENREGISTRE) === abonnement.endpoint) return true;
  const ok = await abonner(abonnement.toJSON());
  if (ok) sessionStorage.setItem(ENREGISTRE, abonnement.endpoint);
  return ok;
}

type Etat = "rien" | "proposer" | "installer" | "actif" | "refuse" | "erreur";

/** Bandeau « Activer les notifications » : une fois par téléphone. Sur iPhone, Bonii doit d'abord être sur l'écran d'accueil. */
export function ActivationNotifications() {
  const [etat, setEtat] = useState<Etat>("rien");
  const [occupe, setOccupe] = useState(false);

  useEffect(() => {
    if (!CLE || !("serviceWorker" in navigator)) return;
    const installe = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
    let annule = false;
    (async () => {
      if (!("PushManager" in window) || !("Notification" in window)) {
        // Safari sur iPhone ne propose les notifications qu'à l'application installée (iOS 16.4 et plus).
        if (/iPhone|iPad|iPod/.test(navigator.userAgent) && !installe && !ecarte() && !annule) setEtat("installer");
        return;
      }
      if (Notification.permission === "granted") await abonnerCeTelephone(CLE).catch(() => false);
      else if (Notification.permission === "default" && !ecarte() && !annule) setEtat("proposer");
    })();
    return () => { annule = true; };
  }, []);

  if (etat === "rien") return null;

  const activer = async () => {
    setOccupe(true);
    try {
      // Demandée au toucher du bouton : Safari refuse la demande sans geste de la personne.
      const permission = await Notification.requestPermission();
      setEtat(permission !== "granted" ? "refuse" : (await abonnerCeTelephone(CLE!)) ? "actif" : "erreur");
    } catch { setEtat("erreur"); }
    setOccupe(false);
  };
  const plusTard = () => { localStorage.setItem(PLUS_TARD, String(Date.now())); setEtat("rien"); };

  const textes: Record<Exclude<Etat, "rien">, string> = {
    proposer: "Recevez une alerte sur cet appareil à chaque message, signalement ou note de frais, et le matin pour les échéances des véhicules.",
    installer: "Pour recevoir les alertes sur iPhone, installez Bonii : touchez Partager, puis « Sur l'écran d'accueil ». Ouvrez ensuite Bonii depuis son icône.",
    actif: "Notifications activées sur cet appareil.",
    refuse: "Notifications refusées. Pour changer d'avis, autorisez-les pour Bonii dans les réglages du navigateur ou du téléphone.",
    erreur: "L'activation n'a pas abouti. Réessayez plus tard, avec du réseau.",
  };
  return (
    <div className="bandeau-notifications" role="status">
      <p>{textes[etat]}</p>
      <div className="actions">
        {etat === "proposer" && <button type="button" className="principal" onClick={activer} disabled={occupe}>{occupe ? "Activation…" : "Activer les notifications"}</button>}
        {etat === "proposer" || etat === "installer"
          ? <button type="button" className="discret" onClick={plusTard}>Plus tard</button>
          : <button type="button" className="discret" onClick={() => setEtat("rien")}>Fermer</button>}
      </div>
    </div>
  );
}
