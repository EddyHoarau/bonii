-- Test d'isolement entre entreprises. À lancer dans l'éditeur SQL de Supabase.
-- Il crée deux entreprises fictives, joue chaque utilisateur, puis ANNULE tout :
-- il se termine toujours par un message d'erreur volontaire.
--   « TESTS RÉUSSIS » : tout va bien, aucune donnée de test ne reste.
--   « ÉCHEC : ... »   : une règle de sécurité laisse passer quelque chose.
do $$
declare
  a uuid := gen_random_uuid();  -- dirigeant de l'entreprise A
  b uuid := gen_random_uuid();  -- dirigeant de l'entreprise B
  c uuid := gen_random_uuid();  -- chauffeur de l'entreprise A
  d uuid := gen_random_uuid();  -- autre chauffeur de l'entreprise A
  nc uuid;                      -- note de frais du chauffeur C
  ea uuid; eb uuid; n int;
  ta uuid; tb uuid;  -- tournées de A et de B
  da uuid; db uuid; sa uuid;  -- donneurs d'ordre de A et de B, simulation de A
  xa uuid; xb uuid;  -- arrêts des tournées de A et de B
  va uuid; vb uuid;  -- véhicules de A et de B
  sg uuid;           -- signalement du chauffeur C
begin
  insert into auth.users (id, email, aud, role) values
    (a, 'test-a@bonii.invalid', 'authenticated', 'authenticated'),
    (b, 'test-b@bonii.invalid', 'authenticated', 'authenticated'),
    (c, 'test-c@bonii.invalid', 'authenticated', 'authenticated'),
    (d, 'test-d@bonii.invalid', 'authenticated', 'authenticated');
  insert into public.entreprises (nom) values ('Test A') returning id into ea;
  insert into public.entreprises (nom) values ('Test B') returning id into eb;
  insert into public.membres values (ea, a, 'dirigeant'), (eb, b, 'dirigeant'), (ea, c, 'chauffeur'), (ea, d, 'chauffeur');
  insert into public.profils_couts (entreprise_id) values (ea), (eb);
  insert into public.simulations (entreprise_id, type, nom, saisie, cree_par) values
    (ea, 'tournee', 'Simulation A', '{}', a),
    (eb, 'tournee', 'Simulation B', '{}', b);
  select id into sa from public.simulations where entreprise_id = ea;
  -- Lot 3 : un donneur d'ordre et une relance par entreprise.
  insert into public.donneurs_ordre (entreprise_id, nom) values (ea, 'Donneur A') returning id into da;
  insert into public.donneurs_ordre (entreprise_id, nom) values (eb, 'Donneur B') returning id into db;
  insert into public.relances (entreprise_id, donneur_ordre_id, prevue_le, objet) values
    (ea, da, current_date, 'Relance A'), (eb, db, current_date, 'Relance B');
  -- Lot 4 : un véhicule par entreprise.
  insert into public.vehicules (entreprise_id, nom) values (ea, 'Véhicule A') returning id into va;
  insert into public.vehicules (entreprise_id, nom) values (eb, 'Véhicule B') returning id into vb;
  -- Lot 2 : une tournée et un arrêt par entreprise, plus une vieille tournée chez A pour la purge.
  insert into public.tournees (entreprise_id, nom, depart, depart_lat, depart_lon) values (ea, 'Tournée A', 'Dépôt A', 48.69, 6.18) returning id into ta;
  insert into public.tournees (entreprise_id, nom, depart, depart_lat, depart_lon) values (eb, 'Tournée B', 'Dépôt B', 49.12, 6.17) returning id into tb;
  insert into public.arrets (entreprise_id, tournee_id, adresse) values (ea, ta, 'Adresse A'), (eb, tb, 'Adresse B');
  insert into public.tournees (entreprise_id, nom, depart, depart_lat, depart_lon, jour) values
    (ea, 'Vieille tournée', 'Dépôt A', 48.69, 6.18, current_date - 8),
    (ea, 'Tournée de la semaine', 'Dépôt A', 48.69, 6.18, current_date - 7);
  insert into public.arrets (entreprise_id, tournee_id, adresse)
    select ea, id, 'Vieille adresse' from public.tournees where nom = 'Vieille tournée' and entreprise_id = ea;
  -- La purge efface la tournée de 8 jours et son arrêt, pas celle de 7 jours.
  select prive.purger_tournees() into n; if n <> 1 then raise exception 'ÉCHEC : la purge a effacé % tournées (attendu 1)', n; end if;
  select count(*) into n from public.arrets where adresse = 'Vieille adresse'; if n <> 0 then raise exception 'ÉCHEC : l''adresse d''une tournée purgée est restée'; end if;
  select count(*) into n from public.tournees where entreprise_id = ea; if n <> 2 then raise exception 'ÉCHEC : la purge a touché une tournée récente'; end if;
  delete from public.tournees where nom = 'Tournée de la semaine' and entreprise_id = ea;

  -- 1. Dirigeant A : ne voit que son entreprise.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.entreprises;   if n <> 1 then raise exception 'ÉCHEC : A voit % entreprises', n; end if;
  select count(*) into n from public.membres;       if n <> 3 then raise exception 'ÉCHEC : A voit % membres (attendu 3)', n; end if;
  select count(*) into n from public.profils_couts; if n <> 1 then raise exception 'ÉCHEC : A voit % profils de coûts', n; end if;
  select count(*) into n from public.simulations;   if n <> 1 then raise exception 'ÉCHEC : A voit % simulations', n; end if;
  select count(*) into n from public.simulations where entreprise_id = eb;
  if n <> 0 then raise exception 'ÉCHEC : A voit les simulations de B'; end if;

  -- A ne peut ni créer, ni modifier, ni supprimer chez B.
  begin
    insert into public.simulations (entreprise_id, type, nom, saisie) values (eb, 'course', 'Intrus', '{}');
    raise exception 'ÉCHEC : A a créé une simulation chez B';
  exception when insufficient_privilege then null;
  end;
  update public.simulations set nom = 'Modifié' where entreprise_id = eb; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : A a modifié une simulation de B'; end if;
  delete from public.simulations where entreprise_id = eb; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : A a supprimé une simulation de B'; end if;
  update public.profils_couts set salaire = 0 where entreprise_id = eb; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : A a modifié les coûts de B'; end if;
  begin
    update public.simulations set entreprise_id = eb where entreprise_id = ea;
    raise exception 'ÉCHEC : A a déplacé sa simulation chez B';
  exception when insufficient_privilege then null;
  end;
  -- A ne peut pas se donner accès à B.
  begin
    insert into public.membres values (eb, a, 'dirigeant');
    raise exception 'ÉCHEC : A s''est ajouté chez B';
  exception when insufficient_privilege then null;
  end;

  -- Lot 3 : A ne voit que son carnet et ne peut rien accrocher à celui de B.
  select count(*) into n from public.donneurs_ordre; if n <> 1 then raise exception 'ÉCHEC : A voit % donneurs d''ordre', n; end if;
  select count(*) into n from public.relances;       if n <> 1 then raise exception 'ÉCHEC : A voit % relances', n; end if;
  begin
    insert into public.donneurs_ordre (entreprise_id, nom) values (eb, 'Intrus');
    raise exception 'ÉCHEC : A a créé un donneur d''ordre chez B';
  exception when insufficient_privilege then null;
  end;
  update public.donneurs_ordre set nom = 'Modifié' where entreprise_id = eb; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : A a modifié le carnet de B'; end if;
  delete from public.relances where entreprise_id = eb; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : A a supprimé une relance de B'; end if;
  begin
    insert into public.relances (entreprise_id, donneur_ordre_id, prevue_le, objet) values (ea, db, current_date, 'Intrus');
    raise exception 'ÉCHEC : A a créé une relance vers un donneur d''ordre de B';
  exception when foreign_key_violation then null;
  end;
  begin
    update public.simulations set donneur_ordre_id = db where id = sa;
    raise exception 'ÉCHEC : A a relié sa simulation à un donneur d''ordre de B';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.donneurs_ordre (entreprise_id, nom) values (ea, 'DONNEUR A');
    raise exception 'ÉCHEC : le même nom est entré deux fois dans le carnet de A';
  exception when unique_violation then null;
  end;
  -- Supprimer un donneur d'ordre efface ses relances, pas la simulation : seul le lien tombe.
  update public.simulations set donneur_ordre_id = da where id = sa;
  delete from public.donneurs_ordre where id = da;
  select count(*) into n from public.relances; if n <> 0 then raise exception 'ÉCHEC : la relance a survécu à son donneur d''ordre'; end if;
  select count(*) into n from public.simulations where id = sa and donneur_ordre_id is null and entreprise_id = ea;
  if n <> 1 then raise exception 'ÉCHEC : la simulation n''a pas survécu à la suppression du donneur d''ordre'; end if;
  insert into public.donneurs_ordre (entreprise_id, nom) values (ea, 'Donneur A') returning id into da;

  -- Lot 4 : A ne voit et ne touche que ses véhicules.
  select count(*) into n from public.vehicules; if n <> 1 then raise exception 'ÉCHEC : A voit % véhicules', n; end if;
  begin
    insert into public.vehicules (entreprise_id, nom) values (eb, 'Intrus');
    raise exception 'ÉCHEC : A a créé un véhicule chez B';
  exception when insufficient_privilege then null;
  end;
  update public.vehicules set nom = 'Modifié' where entreprise_id = eb; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : A a modifié un véhicule de B'; end if;
  delete from public.vehicules where entreprise_id = eb; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : A a supprimé un véhicule de B'; end if;
  begin
    update public.vehicules set entreprise_id = eb where entreprise_id = ea;
    raise exception 'ÉCHEC : A a déplacé son véhicule chez B';
  exception when insufficient_privilege then null;
  end;
  update public.vehicules set conso = 9 where entreprise_id = ea; get diagnostics n = row_count;
  if n <> 1 then raise exception 'ÉCHEC : A ne peut pas modifier son propre véhicule'; end if;
  -- 0015 : carnet de bord, compteur et documents. A ne touche que les véhicules de son entreprise.
  insert into public.carnet_bord (entreprise_id, vehicule_id, type, km) values (ea, va, 'releve', 120000);
  insert into public.carnet_bord (entreprise_id, vehicule_id, type, km, cout) values (ea, va, 'vidange', 118000, 180);
  if (select km from public.vehicules where id = va) is distinct from 120000 then raise exception 'ÉCHEC : le compteur ne suit pas le plus grand relevé'; end if;
  delete from public.carnet_bord where vehicule_id = va and type = 'releve';
  if (select km from public.vehicules where id = va) is distinct from 118000 then raise exception 'ÉCHEC : le compteur ne baisse pas quand un relevé est retiré'; end if;
  begin
    insert into public.carnet_bord (entreprise_id, vehicule_id, type) values (ea, va, 'releve');
    raise exception 'ÉCHEC : un relevé sans kilométrage est accepté';
  exception when check_violation then null;
  end;
  begin
    insert into public.carnet_bord (entreprise_id, vehicule_id, type, km) values (eb, vb, 'releve', 1);
    raise exception 'ÉCHEC : A a écrit dans le carnet de bord de B';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.carnet_bord (entreprise_id, vehicule_id, type, km) values (ea, vb, 'releve', 1);
    raise exception 'ÉCHEC : A a rattaché une ligne de carnet à un véhicule de B';
  exception when foreign_key_violation then null;
  end;
  insert into storage.objects (bucket_id, name) values ('documents', ea || '/vehicules/' || va || '/licence.pdf');
  select count(*) into n from storage.objects where bucket_id = 'documents' and name like ea || '/%';
  if n <> 1 then raise exception 'ÉCHEC : A ne retrouve pas son document'; end if;
  begin
    insert into storage.objects (bucket_id, name) values ('documents', eb || '/vehicules/' || vb || '/intrus.pdf');
    raise exception 'ÉCHEC : A a déposé un document chez B';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects (bucket_id, name) values ('documents', 'sans-entreprise/intrus.pdf');
    raise exception 'ÉCHEC : un document hors dossier d''entreprise est accepté';
  exception when insufficient_privilege then null;
  end;

  -- Lot 2 : A ne voit et ne touche que ses tournées et ses arrêts.
  select count(*) into n from public.tournees; if n <> 1 then raise exception 'ÉCHEC : A voit % tournées', n; end if;
  select count(*) into n from public.arrets;   if n <> 1 then raise exception 'ÉCHEC : A voit % arrêts', n; end if;
  begin
    insert into public.tournees (entreprise_id, nom, depart, depart_lat, depart_lon) values (eb, 'Intrus', 'x', 0, 0);
    raise exception 'ÉCHEC : A a créé une tournée chez B';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.arrets (entreprise_id, tournee_id, adresse) values (ea, tb, 'Intrus');
    raise exception 'ÉCHEC : A a ajouté un arrêt à une tournée de B';
  exception when foreign_key_violation then null;
  end;
  update public.arrets set adresse = 'Modifié' where entreprise_id = eb; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : A a modifié un arrêt de B'; end if;
  delete from public.tournees where entreprise_id = eb; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : A a supprimé une tournée de B'; end if;
  begin
    perform prive.purger_tournees();
    raise exception 'ÉCHEC : un dirigeant peut lancer la purge générale';
  exception when insufficient_privilege then null;
  end;
  update public.arrets set ordre = 2 where tournee_id = ta; get diagnostics n = row_count;
  if n <> 1 then raise exception 'ÉCHEC : A ne peut pas modifier son propre arrêt'; end if;
  -- 0014 : une tournée renvoyée avec le même numéro d'envoi est refusée ; un numéro d'envoi déjà inscrit aussi.
  insert into public.tournees (entreprise_id, nom, depart, depart_lat, depart_lon, envoi) values (ea, 'Envoi A', 'Dépôt A', 48.69, 6.18, '00000000-0000-4000-8000-000000000014');
  begin
    insert into public.tournees (entreprise_id, nom, depart, depart_lat, depart_lon, envoi) values (ea, 'Envoi A', 'Dépôt A', 48.69, 6.18, '00000000-0000-4000-8000-000000000014');
    raise exception 'ÉCHEC : une tournée renvoyée a été créée deux fois';
  exception when unique_violation then null;
  end;
  delete from public.tournees where nom = 'Envoi A';
  insert into public.envois (envoi) values ('00000000-0000-4000-8000-000000000014');
  begin
    insert into public.envois (envoi) values ('00000000-0000-4000-8000-000000000014');
    raise exception 'ÉCHEC : un ajout d''adresses renvoyé a été inscrit deux fois';
  exception when unique_violation then null;
  end;
  begin
    insert into public.envois (user_id, envoi) values (b, gen_random_uuid());
    raise exception 'ÉCHEC : A a inscrit un numéro d''envoi au nom de B';
  exception when insufficient_privilege then null;
  end;

  -- A travaille normalement chez lui.
  update public.profils_couts set salaire = 3100 where entreprise_id = ea; get diagnostics n = row_count;
  if n <> 1 then raise exception 'ÉCHEC : A ne peut pas modifier ses propres coûts'; end if;
  insert into public.simulations (entreprise_id, type, nom, saisie) values (ea, 'course', 'Course A', '{}');
  select count(*) into n from public.simulations; if n <> 2 then raise exception 'ÉCHEC : A ne retrouve pas sa nouvelle simulation'; end if;
  execute 'reset role';

  -- 2. Chauffeur de A : voit son entreprise, pas les coûts ni les simulations.
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.entreprises;   if n <> 1 then raise exception 'ÉCHEC : le chauffeur voit % entreprises', n; end if;
  select count(*) into n from public.profils_couts; if n <> 0 then raise exception 'ÉCHEC : le chauffeur voit les coûts'; end if;
  select count(*) into n from public.simulations;   if n <> 0 then raise exception 'ÉCHEC : le chauffeur voit les simulations'; end if;
  select count(*) into n from public.donneurs_ordre; if n <> 0 then raise exception 'ÉCHEC : le chauffeur voit le carnet'; end if;
  select count(*) into n from public.relances;       if n <> 0 then raise exception 'ÉCHEC : le chauffeur voit les relances'; end if;
  select count(*) into n from public.vehicules;      if n <> 0 then raise exception 'ÉCHEC : le chauffeur voit les véhicules'; end if;
  select count(*) into n from public.carnet_bord;    if n <> 0 then raise exception 'ÉCHEC : le chauffeur voit le carnet de bord'; end if;
  select count(*) into n from storage.objects where bucket_id = 'documents'; if n <> 0 then raise exception 'ÉCHEC : le chauffeur voit les documents des véhicules'; end if;
  select count(*) into n from public.tournees;       if n <> 0 then raise exception 'ÉCHEC : le chauffeur voit les tournées'; end if;
  select count(*) into n from public.arrets;         if n <> 0 then raise exception 'ÉCHEC : le chauffeur voit les arrêts'; end if;
  execute 'reset role';

  -- Lot 5. La tournée de A est confiée au chauffeur C ; une seconde tournée de A reste sans chauffeur.
  update public.tournees set chauffeur_id = c where id = ta;
  insert into public.tournees (entreprise_id, nom, depart, depart_lat, depart_lon) values (ea, 'Tournée sans chauffeur', 'Dépôt A', 48.69, 6.18);
  begin
    update public.tournees set chauffeur_id = c where id = tb;
    raise exception 'ÉCHEC : une tournée de B a été confiée à un chauffeur de A';
  exception when foreign_key_violation then null;
  end;
  -- 0016 : la tournée de A part avec un véhicule de A, jamais avec un véhicule de B.
  update public.tournees set vehicule_id = va where id = ta;
  begin
    update public.tournees set vehicule_id = vb where id = ta;
    raise exception 'ÉCHEC : une tournée de A part avec un véhicule de B';
  exception when foreign_key_violation then null;
  end;

  -- Chauffeur C : sa tournée et ses arrêts en lecture seule, ses notes de frais, son fil de messages.
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.tournees; if n <> 1 then raise exception 'ÉCHEC : le chauffeur voit % tournées (attendu 1, la sienne)', n; end if;
  select count(*) into n from public.arrets;   if n <> 1 then raise exception 'ÉCHEC : le chauffeur voit % arrêts (attendu 1)', n; end if;
  update public.arrets set adresse = 'Modifié' where tournee_id = ta; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : le chauffeur a modifié un arrêt'; end if;
  update public.tournees set nom = 'Modifié' where id = ta; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : le chauffeur a modifié sa tournée'; end if;
  delete from public.tournees where id = ta; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : le chauffeur a supprimé sa tournée'; end if;
  select count(*) into n from public.profils_couts; if n <> 0 then raise exception 'ÉCHEC : le chauffeur voit les coûts'; end if;

  insert into public.notes_frais (entreprise_id, nature, montant, envoi) values (ea, 'Carburant', 62.40, '00000000-0000-4000-8000-000000000013') returning id into nc;
  -- 0013 : la même note renvoyée avec le même numéro d'envoi est refusée.
  begin
    insert into public.notes_frais (entreprise_id, nature, montant, envoi) values (ea, 'Carburant', 62.40, '00000000-0000-4000-8000-000000000013');
    raise exception 'ÉCHEC : une note renvoyée a été enregistrée deux fois';
  exception when unique_violation then null;
  end;
  begin
    insert into public.notes_frais (entreprise_id, user_id, nature, montant) values (ea, d, 'Repas', 15);
    raise exception 'ÉCHEC : C a déposé une note au nom de D';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.notes_frais (entreprise_id, nature, montant, statut) values (ea, 'Repas', 15, 'validee');
    raise exception 'ÉCHEC : C a déposé une note déjà validée';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.notes_frais (entreprise_id, nature, montant) values (eb, 'Repas', 15);
    raise exception 'ÉCHEC : C a déposé une note chez B';
  exception when insufficient_privilege or foreign_key_violation then null;
  end;
  update public.notes_frais set statut = 'validee' where id = nc; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : C a validé sa propre note'; end if;

  insert into public.messages (entreprise_id, chauffeur_id, texte, envoi) values (ea, c, 'Bonjour', '00000000-0000-4000-8000-000000000013');
  begin
    insert into public.messages (entreprise_id, chauffeur_id, texte, envoi) values (ea, c, 'Bonjour', '00000000-0000-4000-8000-000000000013');
    raise exception 'ÉCHEC : un message renvoyé a été enregistré deux fois';
  exception when unique_violation then null;
  end;
  begin
    insert into public.messages (entreprise_id, chauffeur_id, texte) values (ea, d, 'Intrus');
    raise exception 'ÉCHEC : C a écrit dans le fil de D';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.messages (entreprise_id, chauffeur_id, auteur_id, texte) values (ea, c, a, 'Faux');
    raise exception 'ÉCHEC : C a écrit au nom du dirigeant';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.messages set texte = 'Modifié' where chauffeur_id = c;
    raise exception 'ÉCHEC : un message a pu être modifié';
  exception when insufficient_privilege then null;
  end;

  -- 0016 : C voit le nom des véhicules de A, signale en son nom, avec ses propres photos, sans toucher au statut.
  select count(*) into n from public.vehicules_equipe(); if n <> 1 then raise exception 'ÉCHEC : C voit % véhicules dans la liste de l''équipe (attendu 1)', n; end if;
  insert into storage.objects (bucket_id, name) values ('documents', ea || '/signalements/' || c || '/p1.jpg');
  select count(*) into n from storage.objects where bucket_id = 'documents'; if n <> 1 then raise exception 'ÉCHEC : C voit % fichiers (attendu 1, sa photo)', n; end if;
  begin
    insert into storage.objects (bucket_id, name) values ('documents', ea || '/signalements/' || d || '/p1.jpg');
    raise exception 'ÉCHEC : C a déposé une photo dans le dossier de D';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects (bucket_id, name) values ('documents', ea || '/vehicules/' || va || '/faux.pdf');
    raise exception 'ÉCHEC : C a déposé un document de véhicule';
  exception when insufficient_privilege then null;
  end;
  insert into public.signalements (entreprise_id, vehicule_id, type, urgence, km, photos, envoi)
    values (ea, va, 'panne', 'vite', 121000, array[ea || '/signalements/' || c || '/p1.jpg'], '00000000-0000-4000-8000-000000000016') returning id into sg;
  insert into public.signalements (entreprise_id, vehicule_id, type, carrosserie, vitrage, interieur, equipements) values (ea, va, 'controle', true, true, true, true);
  begin
    insert into public.signalements (entreprise_id, vehicule_id, type, urgence, envoi) values (ea, va, 'panne', 'vite', '00000000-0000-4000-8000-000000000016');
    raise exception 'ÉCHEC : un signalement renvoyé a été enregistré deux fois';
  exception when unique_violation then null;
  end;
  begin
    insert into public.signalements (entreprise_id, vehicule_id, type, urgence) values (ea, vb, 'panne', 'vite');
    raise exception 'ÉCHEC : C a signalé un véhicule de B';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.signalements (entreprise_id, vehicule_id, type, urgence) values (eb, vb, 'panne', 'vite');
    raise exception 'ÉCHEC : C a signalé chez B';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.signalements (entreprise_id, vehicule_id, auteur_id, type, urgence) values (ea, va, d, 'panne', 'vite');
    raise exception 'ÉCHEC : C a signalé au nom de D';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.signalements (entreprise_id, vehicule_id, type, urgence, statut) values (ea, va, 'panne', 'vite', 'regle');
    raise exception 'ÉCHEC : C a déposé un signalement déjà réglé';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.signalements (entreprise_id, vehicule_id, type, urgence, photos) values (ea, va, 'panne', 'vite', array[ea || '/vehicules/' || va || '/licence.pdf']);
    raise exception 'ÉCHEC : C a joint un fichier hors de son dossier de photos';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.signalements (entreprise_id, vehicule_id, type, carrosserie) values (ea, va, 'controle', true);
    raise exception 'ÉCHEC : un contrôle incomplet est accepté';
  exception when check_violation then null;
  end;
  begin
    insert into public.signalements (entreprise_id, vehicule_id, type) values (ea, va, 'panne');
    raise exception 'ÉCHEC : une panne sans urgence est acceptée';
  exception when check_violation then null;
  end;
  update public.signalements set statut = 'regle' where id = sg; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : C a réglé son propre signalement'; end if;
  select count(*) into n from public.vehicules; if n <> 0 then raise exception 'ÉCHEC : le chauffeur voit les coûts des véhicules'; end if;
  select count(*) into n from public.carnet_bord; if n <> 0 then raise exception 'ÉCHEC : le chauffeur voit le carnet de bord'; end if;
  execute 'reset role';
  -- Le kilométrage du signalement devient un relevé du carnet, et le compteur suit.
  if (select km from public.vehicules where id = va) is distinct from 121000 then raise exception 'ÉCHEC : le compteur ne suit pas le kilométrage du chauffeur'; end if;
  select count(*) into n from public.carnet_bord where vehicule_id = va and type = 'releve' and saisi_par = c;
  if n <> 1 then raise exception 'ÉCHEC : le relevé du chauffeur n''est pas au carnet (% lignes)', n; end if;

  -- Chauffeur D : ne voit ni la tournée, ni la note, ni le fil de C.
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.tournees;    if n <> 0 then raise exception 'ÉCHEC : D voit la tournée de C'; end if;
  select count(*) into n from public.arrets;      if n <> 0 then raise exception 'ÉCHEC : D voit les arrêts de C'; end if;
  select count(*) into n from public.notes_frais; if n <> 0 then raise exception 'ÉCHEC : D voit la note de C'; end if;
  select count(*) into n from public.messages;    if n <> 0 then raise exception 'ÉCHEC : D lit le fil de C'; end if;
  delete from public.notes_frais where id = nc; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : D a retiré la note de C'; end if;
  select count(*) into n from public.signalements; if n <> 0 then raise exception 'ÉCHEC : D voit les signalements de C'; end if;
  select count(*) into n from storage.objects where bucket_id = 'documents'; if n <> 0 then raise exception 'ÉCHEC : D voit les photos de C'; end if;
  execute 'reset role';

  -- Dirigeant A : voit la note et le fil, répond, valide ; ne peut pas retoucher un montant.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.notes_frais; if n <> 1 then raise exception 'ÉCHEC : A voit % notes de frais (attendu 1)', n; end if;
  select count(*) into n from public.messages;    if n <> 1 then raise exception 'ÉCHEC : A voit % messages (attendu 1)', n; end if;
  -- Le même numéro d'envoi, venant d'une autre personne, passe : l'unicité est par personne.
  insert into public.messages (entreprise_id, chauffeur_id, texte, envoi) values (ea, c, 'Bien reçu', '00000000-0000-4000-8000-000000000013');
  begin
    update public.notes_frais set montant = 1 where id = nc;
    raise exception 'ÉCHEC : le dirigeant a modifié le montant d''une note';
  exception when insufficient_privilege then null;
  end;
  update public.notes_frais set statut = 'validee' where id = nc; get diagnostics n = row_count;
  if n <> 1 then raise exception 'ÉCHEC : le dirigeant ne peut pas valider une note'; end if;
  -- 0016 : A voit les deux signalements, dont un seul à traiter ; il suit le statut, ne retouche rien d'autre.
  select count(*) into n from public.signalements; if n <> 2 then raise exception 'ÉCHEC : A voit % signalements (attendu 2)', n; end if;
  select count(*) into n from public.signalements where a_traiter; if n <> 1 then raise exception 'ÉCHEC : % signalements à traiter (attendu 1)', n; end if;
  update public.signalements set statut = 'en_cours' where id = sg; get diagnostics n = row_count;
  if n <> 1 then raise exception 'ÉCHEC : le dirigeant ne peut pas suivre un signalement'; end if;
  begin
    update public.signalements set note = 'Modifié' where id = sg;
    raise exception 'ÉCHEC : le dirigeant a retouché un signalement';
  exception when insufficient_privilege then null;
  end;
  insert into public.carnet_bord (entreprise_id, vehicule_id, type, cout, signalement_id) values (ea, va, 'reparation', 350, sg);
  begin
    insert into public.carnet_bord (entreprise_id, vehicule_id, type, cout, signalement_id) values (ea, va, 'reparation', 350, sg);
    raise exception 'ÉCHEC : un signalement est entré deux fois au carnet';
  exception when unique_violation then null;
  end;
  execute 'reset role';

  -- Dirigeant B : rien de tout cela.
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.notes_frais; if n <> 0 then raise exception 'ÉCHEC : B voit les notes de frais de A'; end if;
  select count(*) into n from public.messages;    if n <> 0 then raise exception 'ÉCHEC : B lit les messages de A'; end if;
  begin
    insert into public.messages (entreprise_id, chauffeur_id, texte) values (ea, c, 'Intrus');
    raise exception 'ÉCHEC : B a écrit dans un fil de A';
  exception when insufficient_privilege then null;
  end;
  -- 0015 : B ne voit ni le carnet de bord ni les documents de A.
  select count(*) into n from public.carnet_bord; if n <> 0 then raise exception 'ÉCHEC : B voit le carnet de bord de A'; end if;
  -- 0016 : B ne voit ni les signalements de A ni leurs photos, et ne peut pas s'y rattacher.
  select count(*) into n from public.signalements; if n <> 0 then raise exception 'ÉCHEC : B voit les signalements de A'; end if;
  select count(*) into n from public.vehicules_equipe(); if n <> 1 then raise exception 'ÉCHEC : B voit % véhicules dans la liste de l''équipe (attendu 1, le sien)', n; end if;
  update public.signalements set statut = 'regle' where id = sg; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : B a réglé un signalement de A'; end if;
  begin
    insert into public.carnet_bord (entreprise_id, vehicule_id, type, signalement_id) values (eb, vb, 'reparation', sg);
    raise exception 'ÉCHEC : B a rattaché son carnet à un signalement de A';
  exception when foreign_key_violation then null;
  end;
  select count(*) into n from storage.objects where bucket_id = 'documents'; if n <> 0 then raise exception 'ÉCHEC : B voit les documents de A'; end if;
  -- 0014 : B ne voit ni ne retire les numéros d'envoi de A ; le même numéro reste libre pour lui.
  select count(*) into n from public.envois; if n <> 0 then raise exception 'ÉCHEC : B voit les numéros d''envoi de A'; end if;
  delete from public.envois where user_id = a; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : B a retiré un numéro d''envoi de A'; end if;
  insert into public.envois (envoi) values ('00000000-0000-4000-8000-000000000014');
  insert into public.tournees (entreprise_id, nom, depart, depart_lat, depart_lon, envoi) values (eb, 'Envoi B', 'Dépôt B', 49.12, 6.17, '00000000-0000-4000-8000-000000000014');
  execute 'reset role';

  -- 0010 et 0011 : arrêts livrés ou absents. Seuls le chauffeur de la tournée et le dirigeant de l'entreprise les marquent.
  select id into xa from public.arrets where tournee_id = ta;
  select id into xb from public.arrets where tournee_id = tb;
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if not public.marquer_arret(xa, 'absent') then raise exception 'ÉCHEC : le chauffeur ne peut pas marquer son arrêt absent'; end if;
  if not public.marquer_arret(xa, 'livre') then raise exception 'ÉCHEC : le chauffeur ne peut pas cocher son arrêt'; end if;
  if public.marquer_arret(xa, 'perdu') then raise exception 'ÉCHEC : un état inconnu est accepté'; end if;
  if public.marquer_arret(xb, 'livre') then raise exception 'ÉCHEC : le chauffeur a coché un arrêt de B'; end if;
  if public.marquer_arret(xb, 'absent') then raise exception 'ÉCHEC : le chauffeur a marqué absent un arrêt de B'; end if;
  update public.arrets set livre_le = null where id = xa; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : le chauffeur modifie les arrêts sans passer par la fonction'; end if;
  execute 'reset role';
  if (select livre_le is null or absent_le is not null from public.arrets where id = xa) then raise exception 'ÉCHEC : l''arrêt coché n''est pas livré, ou reste absent'; end if;
  begin
    update public.arrets set absent_le = now() where id = xa;
    raise exception 'ÉCHEC : un arrêt est à la fois livré et absent';
  exception when check_violation then null;
  end;
  if (select livre_le is not null or absent_le is not null from public.arrets where id = xb) then raise exception 'ÉCHEC : l''arrêt de B est marqué'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if public.marquer_arret(xa, 'a_livrer') then raise exception 'ÉCHEC : un autre chauffeur a décoché l''arrêt de C'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if public.marquer_arret(xa, 'a_livrer') then raise exception 'ÉCHEC : le dirigeant de B a décoché un arrêt de A'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if not public.marquer_arret(xa, 'a_livrer') then raise exception 'ÉCHEC : le dirigeant de A ne peut pas décocher son arrêt'; end if;
  execute 'reset role';
  if (select livre_le is not null or absent_le is not null from public.arrets where id = xa) then raise exception 'ÉCHEC : l''arrêt décoché est resté marqué'; end if;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
  begin
    perform public.marquer_arret(xa, 'livre');
    raise exception 'ÉCHEC : un visiteur non connecté coche un arrêt';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- 0017 : abonnements aux notifications. Chacun les siens ; un téléphone repris change de titulaire.
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if not public.abonner_push(ea, 'https://fcm.googleapis.com/fcm/send/test-c1', repeat('x', 87), repeat('y', 22)) then raise exception 'ÉCHEC : C ne peut pas abonner son téléphone'; end if;
  if not public.abonner_push(ea, 'https://updates.push.services.mozilla.com/wpush/v2/test-c2', repeat('x', 87), repeat('y', 22)) then raise exception 'ÉCHEC : C ne peut pas abonner un second téléphone'; end if;
  if public.abonner_push(eb, 'https://web.push.apple.com/test-c3', repeat('x', 87), repeat('y', 22)) then raise exception 'ÉCHEC : C s''abonne dans l''entreprise B'; end if;
  begin
    perform public.abonner_push(ea, 'https://exemple.invalid/fcm.googleapis.com/x', repeat('x', 87), repeat('y', 22));
    raise exception 'ÉCHEC : une adresse d''envoi quelconque est acceptée';
  exception when check_violation then null;
  end;
  begin
    perform public.abonner_push(ea, 'http://fcm.googleapis.com/fcm/send/x', repeat('x', 87), repeat('y', 22));
    raise exception 'ÉCHEC : une adresse d''envoi non chiffrée est acceptée';
  exception when check_violation then null;
  end;
  begin
    insert into public.abonnements_push (endpoint, entreprise_id, user_id, cle_p256dh, cle_auth)
      values ('https://fcm.googleapis.com/fcm/send/test-direct', ea, d, repeat('x', 87), repeat('y', 22));
    raise exception 'ÉCHEC : C écrit directement dans la table des abonnements';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.abonnements_push; if n <> 2 then raise exception 'ÉCHEC : C voit % abonnements (attendu 2)', n; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.abonnements_push; if n <> 0 then raise exception 'ÉCHEC : D voit les abonnements de C'; end if;
  delete from public.abonnements_push; get diagnostics n = row_count; if n <> 0 then raise exception 'ÉCHEC : D retire les abonnements de C'; end if;
  if not public.abonner_push(ea, 'https://updates.push.services.mozilla.com/wpush/v2/test-c2', repeat('x', 87), repeat('y', 22)) then raise exception 'ÉCHEC : D ne peut pas reprendre le téléphone de C'; end if;
  select count(*) into n from public.abonnements_push; if n <> 1 then raise exception 'ÉCHEC : D voit % abonnements (attendu 1)', n; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.abonnements_push; if n <> 0 then raise exception 'ÉCHEC : le dirigeant A voit les abonnements de ses chauffeurs'; end if;
  delete from public.abonnements_push; get diagnostics n = row_count; if n <> 0 then raise exception 'ÉCHEC : le dirigeant A retire les abonnements de ses chauffeurs'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.abonnements_push; if n <> 0 then raise exception 'ÉCHEC : B voit les abonnements de A'; end if;
  if public.abonner_push(ea, 'https://fcm.googleapis.com/fcm/send/test-c1', repeat('x', 87), repeat('y', 22)) then raise exception 'ÉCHEC : B prend un téléphone de A'; end if;
  execute 'reset role';
  select count(*) into n from public.abonnements_push where user_id = c and entreprise_id = ea; if n <> 1 then raise exception 'ÉCHEC : C garde % abonnements (attendu 1)', n; end if;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
  begin
    select count(*) into n from public.abonnements_push;
    raise exception 'ÉCHEC : un visiteur non connecté lit les abonnements';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.abonner_push(ea, 'https://fcm.googleapis.com/fcm/send/test-anon', repeat('x', 87), repeat('y', 22));
    raise exception 'ÉCHEC : un visiteur non connecté abonne un téléphone';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- 0018 : désabonnements du rappel par e-mail. Chacun le sien, dans une entreprise dont il est membre.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.desabonnements_email (entreprise_id, user_id) values (ea, a);
  insert into public.desabonnements_email (entreprise_id, user_id, sorte) values (ea, a, 'messages');
  begin
    insert into public.desabonnements_email (entreprise_id, user_id, sorte) values (ea, a, 'tout');
    raise exception 'ÉCHEC : une sorte de désabonnement inconnue est acceptée';
  exception when check_violation then null;
  end;
  begin
    insert into public.desabonnements_email (entreprise_id, user_id) values (ea, c);
    raise exception 'ÉCHEC : A désabonne son chauffeur';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.desabonnements_email (entreprise_id, user_id) values (eb, a);
    raise exception 'ÉCHEC : A se désabonne dans l''entreprise B';
  exception when foreign_key_violation then null;
  end;
  select count(*) into n from public.desabonnements_email; if n <> 2 then raise exception 'ÉCHEC : A voit % désabonnements (attendu 2)', n; end if;
  begin
    update public.desabonnements_email set cree_le = now() where user_id = a;
    raise exception 'ÉCHEC : un désabonnement se modifie';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.desabonnements_email; if n <> 0 then raise exception 'ÉCHEC : B voit le désabonnement de A'; end if;
  delete from public.desabonnements_email; get diagnostics n = row_count; if n <> 0 then raise exception 'ÉCHEC : B réabonne A'; end if;
  begin
    insert into public.desabonnements_email (entreprise_id, user_id) values (ea, a);
    raise exception 'ÉCHEC : B désabonne A';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.desabonnements_email; if n <> 0 then raise exception 'ÉCHEC : C voit le désabonnement de son dirigeant'; end if;
  delete from public.desabonnements_email; get diagnostics n = row_count; if n <> 0 then raise exception 'ÉCHEC : C réabonne son dirigeant'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  delete from public.desabonnements_email; get diagnostics n = row_count; if n <> 2 then raise exception 'ÉCHEC : A ne peut pas se réabonner'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
  begin
    select count(*) into n from public.desabonnements_email;
    raise exception 'ÉCHEC : un visiteur non connecté lit les désabonnements';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  insert into public.desabonnements_email (entreprise_id, user_id) values (ea, c);

  -- C ne peut plus retirer sa note une fois validée ; s'il quitte l'entreprise, sa tournée redevient libre.
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  delete from public.notes_frais where id = nc; get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : C a retiré une note déjà validée'; end if;
  execute 'reset role';
  delete from public.membres where user_id = c;
  select count(*) into n from public.tournees where id = ta and chauffeur_id is null and entreprise_id = ea;
  if n <> 1 then raise exception 'ÉCHEC : la tournée n''a pas survécu au départ de son chauffeur'; end if;
  select count(*) into n from public.notes_frais where user_id = c; if n <> 0 then raise exception 'ÉCHEC : les notes du chauffeur parti sont restées'; end if;
  select count(*) into n from public.signalements where entreprise_id = ea and auteur_id is null;
  if n <> 2 then raise exception 'ÉCHEC : les signalements du chauffeur parti n''ont pas survécu (% restants)', n; end if;
  select count(*) into n from public.abonnements_push where user_id = c; if n <> 0 then raise exception 'ÉCHEC : les téléphones du chauffeur parti reçoivent encore les alertes'; end if;
  select count(*) into n from public.abonnements_push where user_id = d; if n <> 1 then raise exception 'ÉCHEC : le départ de C a retiré le téléphone de D'; end if;
  select count(*) into n from public.desabonnements_email where user_id = c; if n <> 0 then raise exception 'ÉCHEC : le désabonnement du chauffeur parti est resté'; end if;

  -- 3. Visiteur non connecté : aucun accès.
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
  begin
    select count(*) into n from public.simulations;
    raise exception 'ÉCHEC : un visiteur non connecté lit les simulations';
  exception when insufficient_privilege then null;
  end;
  begin
    select count(*) into n from public.donneurs_ordre;
    raise exception 'ÉCHEC : un visiteur non connecté lit le carnet';
  exception when insufficient_privilege then null;
  end;
  begin
    select count(*) into n from public.messages;
    raise exception 'ÉCHEC : un visiteur non connecté lit les messages';
  exception when insufficient_privilege then null;
  end;
  begin
    select count(*) into n from public.notes_frais;
    raise exception 'ÉCHEC : un visiteur non connecté lit les notes de frais';
  exception when insufficient_privilege then null;
  end;
  begin
    select count(*) into n from public.arrets;
    raise exception 'ÉCHEC : un visiteur non connecté lit les arrêts';
  exception when insufficient_privilege then null;
  end;
  begin
    select count(*) into n from public.vehicules;
    raise exception 'ÉCHEC : un visiteur non connecté lit les véhicules';
  exception when insufficient_privilege then null;
  end;
  begin
    select count(*) into n from public.entreprises;
    raise exception 'ÉCHEC : un visiteur non connecté lit les entreprises';
  exception when insufficient_privilege then null;
  end;
  begin
    select count(*) into n from public.carnet_bord;
    raise exception 'ÉCHEC : un visiteur non connecté lit le carnet de bord';
  exception when insufficient_privilege then null;
  end;
  begin
    select count(*) into n from public.envois;
    raise exception 'ÉCHEC : un visiteur non connecté lit les numéros d''envoi';
  exception when insufficient_privilege then null;
  end;
  begin
    select count(*) into n from public.signalements;
    raise exception 'ÉCHEC : un visiteur non connecté lit les signalements';
  exception when insufficient_privilege then null;
  end;
  begin
    select count(*) into n from public.vehicules_equipe();
    raise exception 'ÉCHEC : un visiteur non connecté lit la liste des véhicules';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  raise exception 'TESTS RÉUSSIS : isolement des entreprises vérifié (données de test annulées)';
end $$;
