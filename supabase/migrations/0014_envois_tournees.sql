-- 0014 : une tournée ou un ajout d'adresses renvoyé par Next au retour du réseau (mode hors connexion)
-- ne doit pas être fait deux fois. Même principe que 0013 : le navigateur tire un numéro d'envoi.

-- Nouvelle tournée : un second envoi avec le même numéro, dans la même entreprise, est refusé par la base.
alter table public.tournees add column envoi uuid;
create unique index tournees_envoi_idx on public.tournees (entreprise_id, envoi);

-- Ajout d'adresses : il ajoute des arrêts ou des colis à des arrêts existants, donc rien à marquer sur une ligne.
-- L'action inscrit ici le numéro avant d'écrire ; s'il y est déjà, c'est un renvoi et elle ne refait rien.
-- Chacun ne voit et n'inscrit que ses propres numéros. Les lignes de plus de 7 jours sont effacées par l'application.
create table public.envois (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  envoi uuid not null,
  cree_le timestamptz not null default now(),
  constraint envois_envoi_idx primary key (user_id, envoi)
);
alter table public.envois enable row level security;
revoke all on public.envois from anon, authenticated;
grant select, insert, delete on public.envois to authenticated;
grant select, insert, delete on public.envois to service_role;
create policy "Chacun ses numéros d'envoi" on public.envois
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
