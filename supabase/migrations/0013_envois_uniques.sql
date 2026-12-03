-- 0013 : une note de frais ou un message renvoyé par Next au retour du réseau (mode hors connexion)
-- ne doit pas être enregistré deux fois. Le navigateur tire un numéro d'envoi au moment d'envoyer ;
-- un second envoi avec le même numéro, par la même personne, est refusé par la base.
-- Unicité par personne : le numéro d'un autre ne peut ni bloquer ni révéler quoi que ce soit.
-- Sans numéro (envoi d'avant cette version), rien ne change : les valeurs nulles ne se gênent pas.

alter table public.notes_frais add column envoi uuid;
alter table public.messages add column envoi uuid;
create unique index notes_frais_envoi_idx on public.notes_frais (user_id, envoi);
create unique index messages_envoi_idx on public.messages (auteur_id, envoi);
