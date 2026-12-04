-- 0019 : alertes de messages par e-mail. Un désabonnement dit désormais de quoi :
-- « rappels » (le rappel du matin, migration 0018) ou « messages » (un chauffeur a écrit).
-- Les lignes déjà là concernent le rappel du matin. Les règles RLS ne changent pas.

alter table public.desabonnements_email
  add column sorte text not null default 'rappels' check (sorte in ('rappels', 'messages'));
alter table public.desabonnements_email drop constraint desabonnements_email_pkey;
alter table public.desabonnements_email add primary key (entreprise_id, user_id, sorte);
