-- 0010 : le chauffeur coche ses arrêts livrés.
-- Il garde la lecture seule sur les arrêts (0007) : il ne change que l'heure de livraison, et seulement
-- par la fonction ci-dessous, qui vérifie que la tournée lui est confiée. Le dirigeant peut aussi cocher.

-- Heure de livraison ; vide tant que l'arrêt n'est pas livré. Effacée avec la tournée au bout de 7 jours.
alter table public.arrets add column livre_le timestamptz;

create function public.cocher_arret(arret uuid, livre boolean) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  update public.arrets a
     -- Un second appui sur « Livré » garde la première heure.
     set livre_le = case when livre then coalesce(a.livre_le, now()) else null end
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
revoke all on function public.cocher_arret(uuid, boolean) from public, anon;
grant execute on function public.cocher_arret(uuid, boolean) to authenticated;
