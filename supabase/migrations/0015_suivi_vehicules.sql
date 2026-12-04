-- 0015 : lot véhicules, étape A. Kilométrage, vidange, antipollution, carnet de bord et documents du véhicule.
-- Réservé au dirigeant ; le chauffeur saisira ses relevés et ses signalements à l'étape B.

alter table public.vehicules
  -- Kilométrage du compteur : le plus grand relevé du carnet de bord, tenu à jour par la base (déclencheur plus bas).
  add column km integer check (km between 0 and 2000000),
  -- Prochaine vidange, en kilomètres au compteur. Vide : pas de rappel.
  add column vidange_km integer check (vidange_km between 0 and 2000000),
  add column antipollution_le date,
  add constraint vehicules_entreprise_id_key unique (entreprise_id, id);

-- Carnet de bord : relevés du compteur et interventions (vidange, pneus, réparations…), avec date, kilométrage et coût.
create table public.carnet_bord (
  id uuid primary key default gen_random_uuid(),
  entreprise_id uuid not null,
  vehicule_id uuid not null,
  le date not null default current_date,
  type text not null check (type in ('releve', 'vidange', 'pneus', 'reparation', 'carrosserie', 'controle_technique', 'antipollution', 'autre')),
  km integer check (km between 0 and 2000000),
  cout numeric check (cout between 0 and 1000000),
  note text check (length(note) <= 1000),
  saisi_par uuid default auth.uid() references auth.users (id) on delete set null,
  -- Numéro d'envoi tiré par le navigateur : une ligne renvoyée par Next au retour du réseau n'est pas enregistrée deux fois.
  envoi uuid,
  cree_le timestamptz not null default now(),
  -- Un relevé du compteur sans kilométrage ne dit rien.
  check (type <> 'releve' or km is not null),
  -- Une ligne ne peut porter que sur un véhicule de la même entreprise.
  foreign key (entreprise_id, vehicule_id) references public.vehicules (entreprise_id, id) on delete cascade
);
create index carnet_bord_vehicule_idx on public.carnet_bord (vehicule_id, le desc, cree_le desc);
create unique index carnet_bord_envoi_idx on public.carnet_bord (saisi_par, envoi);

alter table public.carnet_bord enable row level security;
revoke all on public.carnet_bord from anon, authenticated;
grant select, insert, delete on public.carnet_bord to authenticated;
grant select, insert, update, delete on public.carnet_bord to service_role;
create policy "Le dirigeant gère le carnet de bord de ses véhicules" on public.carnet_bord
  for all to authenticated using (prive.est_dirigeant(entreprise_id)) with check (prive.est_dirigeant(entreprise_id));

-- Le compteur du véhicule suit le carnet : ajouter ou retirer une ligne le recalcule.
-- Security definer : à l'étape B, un chauffeur ajoutera des relevés sans pouvoir modifier les véhicules.
create function prive.maj_km_vehicule() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v uuid := coalesce(new.vehicule_id, old.vehicule_id);
begin
  update public.vehicules set km = (select max(km) from public.carnet_bord where vehicule_id = v) where id = v;
  return null;
end $$;
revoke all on function prive.maj_km_vehicule() from public, anon, authenticated;
create trigger carnet_bord_km after insert or delete on public.carnet_bord
  for each row execute function prive.maj_km_vehicule();

-- Documents (licence, carte grise, assurance…) : fichiers privés, rangés sous « <entreprise>/vehicules/<véhicule>/ ».
-- 5 Mo au plus, PDF ou image. Seul le dirigeant de l'entreprise du chemin les lit, les dépose et les retire.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 5242880, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

create function prive.entreprise_du_chemin(chemin text) returns uuid
language sql immutable set search_path = ''
as $$
  select case when split_part(chemin, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then split_part(chemin, '/', 1)::uuid end
$$;
revoke all on function prive.entreprise_du_chemin(text) from public, anon;
grant execute on function prive.entreprise_du_chemin(text) to authenticated;

create policy "Le dirigeant lit les documents de son entreprise" on storage.objects
  for select to authenticated using (bucket_id = 'documents' and prive.est_dirigeant(prive.entreprise_du_chemin(name)));
create policy "Le dirigeant dépose les documents de son entreprise" on storage.objects
  for insert to authenticated with check (bucket_id = 'documents' and prive.est_dirigeant(prive.entreprise_du_chemin(name)));
create policy "Le dirigeant retire les documents de son entreprise" on storage.objects
  for delete to authenticated using (bucket_id = 'documents' and prive.est_dirigeant(prive.entreprise_du_chemin(name)));
