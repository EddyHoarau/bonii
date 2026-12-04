-- 0017 : lot véhicules, étape C. Notifications sur les téléphones (Web Push).
-- Un abonnement = un navigateur d'un téléphone. Chacun ne voit et ne retire que les siens ;
-- seul le serveur (clé secrète) les lit tous, pour envoyer les alertes.

create table public.abonnements_push (
  -- Adresse du service d'envoi du navigateur : Google, Mozilla, Apple ou Microsoft, rien d'autre
  -- (le serveur y envoie des requêtes : une adresse quelconque en ferait un relais).
  endpoint text primary key check (
    length(endpoint) <= 1000
    and endpoint ~ '^https://([a-z0-9-]+\.)*(googleapis\.com|mozilla\.com|push\.apple\.com|notify\.windows\.com)/'
  ),
  entreprise_id uuid not null,
  user_id uuid not null,
  cle_p256dh text not null check (length(cle_p256dh) between 20 and 200),
  cle_auth text not null check (length(cle_auth) between 10 and 100),
  cree_le timestamptz not null default now(),
  -- Le membre quitte l'entreprise : ses téléphones ne reçoivent plus rien.
  foreign key (entreprise_id, user_id) references public.membres (entreprise_id, user_id) on delete cascade
);
create index abonnements_push_membre_idx on public.abonnements_push (entreprise_id, user_id);
create index abonnements_push_user_idx on public.abonnements_push (user_id);

alter table public.abonnements_push enable row level security;
create policy "Chacun voit ses abonnements" on public.abonnements_push
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Chacun retire ses abonnements" on public.abonnements_push
  for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.abonnements_push from anon, authenticated;
grant select, delete on public.abonnements_push to authenticated;
-- Le serveur lit les abonnements pour envoyer, et retire ceux que le service d'envoi déclare périmés.
grant select, delete on public.abonnements_push to service_role;

-- Abonne le téléphone pour la personne connectée, dans une entreprise dont elle est membre.
-- Le même téléphone passé à un autre chauffeur change de titulaire : l'ancien n'y reçoit plus rien.
create function public.abonner_push(entreprise uuid, adresse text, p256dh text, secret text) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not prive.est_membre(entreprise) then return false; end if;
  insert into public.abonnements_push (endpoint, entreprise_id, user_id, cle_p256dh, cle_auth)
  values (adresse, entreprise, (select auth.uid()), p256dh, secret)
  on conflict (endpoint) do update set entreprise_id = excluded.entreprise_id, user_id = excluded.user_id,
    cle_p256dh = excluded.cle_p256dh, cle_auth = excluded.cle_auth, cree_le = now();
  return true;
end $$;
revoke all on function public.abonner_push(uuid, text, text, text) from public, anon;
grant execute on function public.abonner_push(uuid, text, text, text) to authenticated;
