-- 0008 : tournées, suite. Plusieurs colis par adresse, livraison avant une heure donnée,
-- arrivée au choix et heure de fin calculée. Aucune nouvelle table : les règles RLS de 0006 et 0007
-- (dirigeant : tout ; chauffeur : lecture de ses tournées) couvrent ces colonnes.
-- Le temps de livraison passe de « par arrêt » à « par colis ». L'ancienne colonne reste le temps
-- que la nouvelle version soit en ligne ; elle est retirée par la migration 0009.

alter table public.tournees
  add column minutes_par_colis numeric not null default 1.5 check (minutes_par_colis between 0 and 120),
  -- depart : retour au point de départ ; adresse : une autre adresse ; dernier : la tournée finit au dernier arrêt.
  add column arrivee_mode text not null default 'depart' check (arrivee_mode in ('depart', 'adresse', 'dernier')),
  add column arrivee text check (length(trim(arrivee)) between 1 and 300),
  add column arrivee_lat double precision,
  add column arrivee_lon double precision,
  -- Heure de fin du dernier calcul (à Paris) ; vide tant qu'il n'est pas fait ou plus à jour.
  add column fin time,
  add constraint tournees_arrivee_complete check (
    arrivee_mode <> 'adresse' or (arrivee is not null and arrivee_lat is not null and arrivee_lon is not null)
  );

-- Les tournées existantes gardent le même résultat : 1 colis par arrêt, même temps.
update public.tournees set minutes_par_colis = minutes_par_arret;

alter table public.arrets
  add column colis integer not null default 1 check (colis between 1 and 999),
  -- Livrer avant cette heure (à Paris), si besoin. Le calcul fait tout pour la tenir sans jamais écarter l'arrêt.
  add column avant time;
