-- 0016 : lot véhicules, étape B. Signalements et contrôles visuels du chauffeur, véhicule de la tournée.
-- Le chauffeur ne lit toujours pas la table des véhicules (coûts) : il passe par vehicules_equipe().

-- Véhicule de la tournée, choisi par le dirigeant comme le chauffeur. Le véhicule supprimé, la tournée reste.
alter table public.tournees add column vehicule_id uuid;
alter table public.tournees add constraint tournees_vehicule_fk
  foreign key (entreprise_id, vehicule_id) references public.vehicules (entreprise_id, id)
  on delete set null (vehicule_id);

-- Liste des véhicules de l'entreprise pour tous ses membres : nom et immatriculation, jamais les coûts.
create function public.vehicules_equipe() returns table (id uuid, nom text, immatriculation text)
language sql stable security definer set search_path = ''
as $$
  select v.id, v.nom, v.immatriculation from public.vehicules v where prive.est_membre(v.entreprise_id) order by v.nom
$$;
revoke all on function public.vehicules_equipe() from public, anon;
grant execute on function public.vehicules_equipe() to authenticated;

-- Signalement (panne, dommage, carrosserie, vitrage) ou contrôle visuel d'un véhicule, par un membre de l'entreprise.
create table public.signalements (
  id uuid primary key default gen_random_uuid(),
  entreprise_id uuid not null,
  vehicule_id uuid not null,
  -- Le chauffeur quitte l'entreprise : son signalement reste dans l'historique du véhicule.
  auteur_id uuid default auth.uid(),
  type text not null check (type in ('controle', 'panne', 'dommage', 'carrosserie', 'vitrage')),
  urgence text check (urgence in ('attendre', 'vite', 'immobilise')),
  -- Contrôle visuel : vrai pour « OK », faux pour « problème ».
  carrosserie boolean, vitrage boolean, interieur boolean, equipements boolean,
  km integer check (km between 0 and 2000000),
  note text check (length(note) <= 1000),
  -- Chemins des photos dans le stockage « documents », sous « <entreprise>/signalements/<auteur>/ ».
  photos text[] not null default '{}' check (cardinality(photos) <= 4),
  statut text not null default 'nouveau' check (statut in ('nouveau', 'en_cours', 'regle')),
  -- Un contrôle où tout va bien n'est qu'un historique : rien à traiter pour le dirigeant.
  a_traiter boolean generated always as (type <> 'controle' or not (carrosserie and vitrage and interieur and equipements)) stored,
  envoi uuid,
  cree_le timestamptz not null default now(),
  check (type = 'controle' or urgence is not null),
  check (type <> 'controle' or (carrosserie is not null and vitrage is not null and interieur is not null and equipements is not null)),
  unique (entreprise_id, id),
  foreign key (entreprise_id, vehicule_id) references public.vehicules (entreprise_id, id) on delete cascade,
  foreign key (entreprise_id, auteur_id) references public.membres (entreprise_id, user_id) on delete set null (auteur_id)
);
create index signalements_entreprise_idx on public.signalements (entreprise_id, cree_le desc);
create index signalements_vehicule_idx on public.signalements (vehicule_id, cree_le desc);
create unique index signalements_envoi_idx on public.signalements (auteur_id, envoi);

alter table public.signalements enable row level security;
revoke all on public.signalements from anon, authenticated;
-- Seul le statut se modifie : personne ne retouche un signalement après coup.
grant select, insert on public.signalements to authenticated;
grant update (statut) on public.signalements to authenticated;
grant select, insert, update, delete on public.signalements to service_role;

create policy "Chacun voit ses signalements, le dirigeant ceux de l'entreprise" on public.signalements
  for select to authenticated using (auteur_id = (select auth.uid()) or prive.est_dirigeant(entreprise_id));
create policy "Chacun signale en son nom, avec ses propres photos" on public.signalements
  for insert to authenticated with check (
    auteur_id = (select auth.uid()) and prive.est_membre(entreprise_id) and statut = 'nouveau'
    and not exists (select 1 from unnest(photos) p where p not like entreprise_id || '/signalements/' || (select auth.uid()) || '/%')
  );
create policy "Le dirigeant suit les signalements" on public.signalements
  for update to authenticated using (prive.est_dirigeant(entreprise_id)) with check (prive.est_dirigeant(entreprise_id));

-- Le kilométrage saisi par le chauffeur devient un relevé du carnet de bord (le compteur suit, migration 0015).
-- Security definer : le chauffeur n'écrit pas lui-même dans le carnet de bord.
create function prive.releve_du_signalement() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.carnet_bord (entreprise_id, vehicule_id, le, type, km, note, saisi_par)
  values (new.entreprise_id, new.vehicule_id, (now() at time zone 'Europe/Paris')::date, 'releve', new.km, 'Relevé du chauffeur', new.auteur_id);
  return null;
end $$;
revoke all on function prive.releve_du_signalement() from public, anon, authenticated;
create trigger signalements_releve after insert on public.signalements
  for each row when (new.km is not null) execute function prive.releve_du_signalement();

-- Un signalement réglé peut devenir une intervention du carnet de bord, une seule fois.
alter table public.carnet_bord add column signalement_id uuid;
alter table public.carnet_bord add constraint carnet_bord_signalement_fk
  foreign key (entreprise_id, signalement_id) references public.signalements (entreprise_id, id) on delete set null (signalement_id);
-- Par entreprise : une autre entreprise qui tente le même identifiant ne peut pas apprendre qu'il existe.
create unique index carnet_bord_signalement_idx on public.carnet_bord (entreprise_id, signalement_id);

-- Photos des signalements : chaque membre dépose et voit les siennes ; le dirigeant voit tout (règles de 0015).
create policy "Le membre dépose les photos de ses signalements" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'documents' and prive.est_membre(prive.entreprise_du_chemin(name))
    and split_part(name, '/', 2) = 'signalements' and split_part(name, '/', 3) = (select auth.uid())::text
  );
create policy "Le membre voit les photos de ses signalements" on storage.objects
  for select to authenticated using (
    bucket_id = 'documents' and prive.est_membre(prive.entreprise_du_chemin(name))
    and split_part(name, '/', 2) = 'signalements' and split_part(name, '/', 3) = (select auth.uid())::text
  );
