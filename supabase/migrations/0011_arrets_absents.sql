-- 0011 : « Absent » à côté de « Livré ». Personne pour réceptionner : les colis sont à replacer.
-- Un arrêt est soit à livrer, soit livré, soit absent. La nouvelle fonction marquer_arret remplace
-- cocher_arret, gardée le temps que la nouvelle version soit en ligne puis retirée par 0012.

alter table public.arrets
  add column absent_le timestamptz,
  add constraint arrets_livre_ou_absent check (livre_le is null or absent_le is null);

create function public.marquer_arret(arret uuid, etat text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  if etat is null or etat not in ('a_livrer', 'livre', 'absent') then return false; end if;
  update public.arrets a
     -- Un second appui garde la première heure.
     set livre_le = case when etat = 'livre' then coalesce(a.livre_le, now()) end,
         absent_le = case when etat = 'absent' then coalesce(a.absent_le, now()) end
   where a.id = arret
     and exists (
       select 1 from public.tournees t
        where t.id = a.tournee_id
          and (t.chauffeur_id = (select auth.uid())
               or exists (select 1 from public.membres m
                           where m.entreprise_id = t.entreprise_id and m.user_id = (select auth.uid()) and m.role = 'dirigeant'))
     );
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke all on function public.marquer_arret(uuid, text) from public, anon;
grant execute on function public.marquer_arret(uuid, text) to authenticated;
