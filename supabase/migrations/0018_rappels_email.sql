-- 0018 : rappel du matin par e-mail. Une ligne ici = ce dirigeant ne veut plus le recevoir.
-- Chacun ne voit, n'ajoute et ne retire que la sienne (case de « Mes coûts ») ;
-- le serveur (clé secrète) lit tout pour l'envoi et ajoute celles du lien « Se désabonner ».

create table public.desabonnements_email (
  entreprise_id uuid not null,
  user_id uuid not null,
  cree_le timestamptz not null default now(),
  primary key (entreprise_id, user_id),
  -- Le membre quitte l'entreprise : sa ligne part avec lui.
  foreign key (entreprise_id, user_id) references public.membres (entreprise_id, user_id) on delete cascade
);
create index desabonnements_email_user_idx on public.desabonnements_email (user_id);

alter table public.desabonnements_email enable row level security;
create policy "Chacun voit son choix" on public.desabonnements_email
  for select to authenticated using (user_id = (select auth.uid()));
-- La clé étrangère vers membres garantit que la personne est bien membre de cette entreprise.
create policy "Chacun se désabonne" on public.desabonnements_email
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Chacun se réabonne" on public.desabonnements_email
  for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.desabonnements_email from anon, authenticated;
grant select, insert, delete on public.desabonnements_email to authenticated;
grant select, insert on public.desabonnements_email to service_role;
