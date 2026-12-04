# Structure de Bonii

Application web pour les dirigeants de petites entreprises de transport et de livraison
de colis (1 à 5 véhicules). Aucun nom de client dans le code : chaque entreprise ne voit
que ses propres données (règles RLS de Supabase sur toutes les tables).

## Dossiers

| Dossier | Rôle |
|---|---|
| `prototype/` | Prototype validé, référence du moteur et du design. Ne pas modifier. |
| `src/moteur/` | Moteur de calcul, sans interface ni réseau. Tests : `npm test`. |
| `src/app/` | Écrans (Next.js, App Router). Connexion, accès et mot de passe à la racine. |
| `src/app/(espace)/` | Pages connectées, sous un cadre commun (`layout.tsx`) : menu de gauche sur ordinateur, onglets en bas sur téléphone. Le dossier entre parenthèses ne change pas les adresses. |
| `src/lib/navigation.ts` | Rubriques du menu selon le rôle, rubrique active, fil d'Ariane. |
| `src/components/` | Morceaux d'écran réutilisés. |
| `src/lib/echeances.ts` | Dates et délais (relances, échéances), à l'heure de Paris. |
| `src/lib/tournees.ts`, `src/lib/services.ts` | Tournée du jour : calculs sans réseau, et appels aux trois services. |
| `src/lib/icones.tsx` | Seul endroit où les icônes Phosphor (trait fin) sont importées. |
| `supabase/migrations/` | Tables et règles de sécurité, dans l'ordre d'application. |

## Règles du moteur à connaître

- Le coût horaire du chauffeur sur une course se calcule sur 151,67 h par mois (durée
  légale). Les congés et les heures non productives n'y sont pas, donc le prix plancher
  est un peu optimiste. Un réglage « heures réellement travaillées » pourra être ajouté.
- « Jours travaillés par mois » vient du profil de coûts (22 par défaut) et peut être
  changé dans une tournée.
- La carte animée est une illustration : son ordre de passage n'est pas une vraie tournée.

## Lot 1 (construit)

Connexion par lien e-mail (comptes sur invitation), profil de coûts par entreprise,
simulateur tournée et course, simulations enregistrées et figées (statut : à l'étude,
répondu, gagné, perdu), export PDF interne.

## Lot 2 (construit, pas encore essayé avec les vrais services) : tournée du jour

Tournées (`/tournees`, fiche sur `/tournees/fiche`) réservées au dirigeant. Les adresses se
saisissent à la main ou se lisent sur des photos et captures d'écran ; dans les deux cas elles
passent par une zone de texte que le dirigeant vérifie avant d'ajouter. Chaque adresse est
placée sur la carte, et celles qui sont introuvables ou douteuses sont signalées et
corrigeables. L'ordre de passage et l'heure d'arrivée à chaque arrêt sont calculés par un
moteur existant, jamais par un algorithme maison. Migration : `0006_tournees.sql`.

| Besoin | Service | Clé (serveur, dans `.env.local` et sur Vercel) |
|---|---|---|
| Lire les photos | API Claude, modèle Haiku | `ANTHROPIC_API_KEY` |
| Placer les adresses | Géocodage public de l'IGN | aucune |
| Ordre de passage | Google Route Optimization | `GCP_PROJECT_NUMBER`, `GCP_SERVICE_ACCOUNT_EMAIL` (sans clé : fédération d'identité Vercel OIDC) |

Sans clé, le lot marche quand même en saisie à la main, sans calcul de l'ordre. Le code de
ces appels est dans `src/lib/services.ts` ; tout ce qui se calcule sans réseau (et se teste)
est dans `src/lib/tournees.ts`.

Données personnelles : seules les adresses sont gardées (la consigne de lecture interdit les
noms et les téléphones), les photos sont réduites par le navigateur, envoyées à l'API Claude
et jamais enregistrées. Les tournées sont effacées 7 jours après leur date : chaque nuit si
l'extension pg_cron est disponible, et à chaque nouvelle tournée pour l'entreprise concernée.

Ordre de passage Google essayé en ligne le 4 décembre 2026 (3 arrêts à Nancy) : jeton Vercel
vers Google, champs de la réponse et heures de passage corrects, aucune erreur. Reste à vérifier
au premier essai réel de la lecture : la version d'API et le format de sortie, le seuil de
fiabilité des adresses (0,7).

## Lot 3 (construit) : prospects et donneurs d'ordre

Carnet (`/carnet`) réservé au dirigeant : prospects, clients, anciens clients, avec une fiche
par contact (`/carnet/fiche`). Relances datées, à cocher « Fait » ; celles qui sont dues
s'affichent en nombre à côté de « Mon carnet ». Le nom tapé dans une simulation est relié
au carnet (un nom nouveau y entre comme prospect) ; la simulation garde aussi le nom tel
qu'il a été tapé. Migration : `0004_carnet.sql`.

## Lot 4 (construit) : véhicules et rappels

Véhicules (`/vehicules`, fiche sur `/vehicules/fiche`) réservés au dirigeant : prochaines
échéances du contrôle technique, de l'assurance et des pneus, à l'orange 30 jours avant et
au rouge une fois dépassées ; leur nombre s'affiche à côté de « Mes véhicules ». Chaque
véhicule peut porter ses propres coûts (consommation, loyer, assurance, entretien) : dans
le simulateur, le choisir pose ces coûts par-dessus « Mes coûts ». Migration : `0005_vehicules.sql`.

Suivi du véhicule (lot véhicules, étape A, migration `0015_suivi_vehicules.sql`) :
- **Carnet de bord** : relevés du compteur et interventions (vidange, pneus, réparation, carrosserie,
  contrôle technique, antipollution), avec date, kilométrage, coût et commentaire. Le compteur du
  véhicule est le plus grand kilométrage du carnet, tenu à jour par la base.
- **Prochaine vidange** en kilomètres : orange 1 000 km avant, rouge une fois dépassée, comptée dans
  les rappels du menu. Échéance **antipollution** à côté du contrôle technique.
- **Documents** (licence, carte grise, assurance) : PDF ou image de 5 Mo au plus, dans le stockage privé
  `documents` de Supabase, sous `<entreprise>/vehicules/<véhicule>/`. Les règles RLS lisent l'entreprise
  dans le chemin ; on ne les ouvre que par un lien signé valable une heure. Une photo lourde est réduite
  sur l'appareil avant l'envoi. Le fichier ne passe pas par Vercel (qui refuse plus de 4,5 Mo) : le serveur
  vérifie la demande et rend une adresse de dépôt signée, valable pour ce seul chemin, où le navigateur
  l'envoie tout droit. Supprimer le véhicule efface ses documents.

Signalements des chauffeurs (lot véhicules, étape B, migration `0016_signalements.sql`, page `/signalements`) :
- Le chauffeur **signale** un problème (panne mécanique, dommage, carrosserie, vitrage) avec son urgence
  (peut attendre, à voir vite, véhicule immobilisé), ou rend un **contrôle visuel** (carrosserie, vitrage,
  intérieur, équipements : OK ou problème) avec le compteur. 4 photos au plus, réduites sur le téléphone
  (1 Mo chacune au plus, l'envoi reste sous la limite de Vercel), rangées sous
  `<entreprise>/signalements/<auteur>/`. Le commentaire se dicte avec le micro du clavier : aucun
  enregistrement de voix n'est gardé.
- Le véhicule est déjà choisi d'après la tournée du jour : le dirigeant choisit le **véhicule de la
  tournée** sur sa fiche, comme le chauffeur. Le chauffeur ne lit pas la table des véhicules (coûts) :
  la fonction `vehicules_equipe()` ne lui rend que le nom et l'immatriculation.
- Le kilométrage du chauffeur devient un relevé du carnet de bord (déclencheur de la base).
- Le dirigeant voit la liste, les plus urgents en haut, et le nombre de nouveaux dans le menu. Il passe un
  signalement « en cours », répond (la réponse arrive dans le fil de messages du chauffeur) et le règle ;
  le réglage peut créer une ligne du carnet, une seule fois par signalement. La fiche du véhicule montre
  l'historique et l'état général donné par le dernier contrôle visuel.
- Un chauffeur ne voit que ses signalements et ses photos. S'il quitte l'entreprise, ses signalements
  restent dans l'historique du véhicule. Supprimer le véhicule efface ses signalements et leurs photos.

Notifications sur les téléphones (lot véhicules, étape C, migration `0017_notifications.sql`) :
- Bonii **s'installe comme une application** (`src/app/manifest.ts`, icônes dans `public/`). Sur iPhone
  (iOS 16.4 et plus), les notifications ne marchent qu'une fois Bonii ajouté à l'écran d'accueil : un
  bandeau l'explique. Ailleurs, un bandeau propose « Activer les notifications », une fois par appareil.
- Le **service worker** `public/sw.js` ne fait qu'afficher les notifications et ouvrir la bonne page au
  toucher. Il ne met rien en cache : le hors connexion reste celui de Next.
- Qui est prévenu : le dirigeant à chaque nouveau signalement (pas pour un contrôle où tout va bien),
  message ou note de frais d'un chauffeur ; le chauffeur quand son dirigeant lui écrit ou répond à un
  signalement. L'envoi part après la réponse (`after`) : une alerte perdue ne fait jamais échouer un
  enregistrement, et un envoi rejoué au retour du réseau ne prévient pas deux fois.
- **Chaque matin** (tâche Vercel `/cron/echeances`, 5 h UTC, dans `vercel.json`) : le dirigeant reçoit les
  échéances à 30, 7 et 1 jour(s) et le jour même ; le lundi, en plus, les retards et la vidange à moins de
  1 000 km. La route refuse tout appel sans `CRON_SECRET`, clé que seul Vercel connaît.
- Les abonnements (`abonnements_push`) : chacun ne voit et ne retire que les siens ; on s'abonne par la
  fonction `abonner_push()`, qui vérifie l'entreprise et n'accepte que les services d'envoi de Google,
  Mozilla, Apple et Microsoft. Seul le serveur les lit tous (clé secrète, `src/lib/push.ts`) pour envoyer.
  Un abonnement que le service déclare périmé est retiré. À la déconnexion, le téléphone se désabonne :
  la personne suivante ne reçoit pas les alertes de la précédente.
- Clés : `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` et `CRON_SECRET`, dans `.env.local` et
  dans Vercel (production). La clé privée et le secret n'apparaissent nulle part ailleurs.

Prix du carburant (données publiques du ministère de l'Économie, prix-carburants.gouv.fr, sans clé) :
- **« Faire le plein »** sur la fiche de la tournée et dans « Ma tournée » du chauffeur : les 5 stations
  les moins chères en gazole à moins de 2 km du départ ou d'un arrêt, prix TTC, date du prix (ceux de
  plus de 7 jours sont écartés), automate 24 h/24 et bouton de guidage. Les distances sont à vol
  d'oiseau : Bonii connaît les arrêts, pas la route entre eux.
- **« Mes coûts »** propose le prix médian du jour à moins de 5 km du départ de la dernière tournée,
  en TTC et hors taxe (TVA de 20 % retirée, récupérable en entier sur le gazole d'un utilitaire) ;
  « Utiliser ce prix » le reporte dans « Gazole hors taxe », à enregistrer.
- Seul un rectangle arrondi au kilomètre part chez le service public, jamais les adresses. Les prix
  sont gardés une heure par zone (`"use cache"`, `src/lib/services.ts`) ; une panne affiche « prix
  indisponibles » sans être gardée. Rien n'est stocké en base. Calculs : `src/lib/carburant.ts`.

Rappel du matin par e-mail (migration `0018_rappels_email.sql`) :
- La même tâche du matin envoie au dirigeant **un e-mail, seulement s'il y a quelque chose** : les
  relances du jour (et, le lundi, celles en retard) et les mêmes échéances de véhicules que la
  notification. Contenu : `src/lib/rappels.ts` ; envoi : `src/lib/email.ts`, par le service Resend.
- Une clé d'envoi par jour (`Idempotency-Key`) : si Vercel lance la tâche deux fois, personne ne reçoit
  deux e-mails. Une panne d'e-mail n'empêche pas les notifications.
- **Se désabonner** : lien en bas de l'e-mail et bouton « Se désabonner » de Gmail et Outlook
  (`/desabonnement`, sans connexion). Le lien est signé (HMAC avec `CRON_SECRET`) : on ne
  désabonne personne d'autre en changeant l'adresse. Ouvrir le lien ne change rien, il faut toucher le
  bouton (les antivirus des messageries ouvrent les liens). « Mes coûts » arrête ou rétablit le rappel.
- `desabonnements_email` : chacun ne voit, n'ajoute et ne retire que sa ligne, dans une entreprise dont
  il est membre ; elle part avec lui s'il quitte l'entreprise.
- Clés : `RESEND_API_KEY` (secrète) et `EMAIL_EXPEDITEUR` (« Bonii <rappels@domaine> », domaine vérifié
  chez Resend), dans `.env.local` et dans Vercel. Sans elles, la tâche du matin le signale (`erreurEmails`).
- **Alerte de message** (migration `0019_alertes_messages_email.sql`) : quand un chauffeur écrit, le
  dirigeant reçoit un e-mail (texte du message, bouton vers la conversation), seulement au premier
  message après 30 minutes sans échange dans cette conversation. On ne répond pas par e-mail : la
  conversation reste dans Bonii. Envoi après la réponse (`after`, `src/lib/alerte-message.ts`) : une
  panne d'e-mail ne touche jamais le message. Pas d'e-mail aux chauffeurs.
- `desabonnements_email.sorte` (« rappels » ou « messages ») : on coupe l'un sans l'autre, par le lien de
  chaque e-mail ou dans « Mes coûts ». Les liens du rappel gardent leur forme d'origine.
- Essai : `/cron/echeances?entreprise=<id>` (avec la clé) n'envoie qu'à cette entreprise. Les comptes en
  `.invalid` sont sautés.

## Lot 5 (construit) : accès chauffeur

Le dirigeant ajoute ses chauffeurs dans « Mon équipe » (`/equipe`) : nom et adresse e-mail,
connexion par lien comme lui. Le lien part par e-mail au chauffeur, au nom de l'entreprise
(« Transports X via Bonii », réponses au dirigeant), et reste affiché pour SMS ou WhatsApp ;
« Nouveau lien » fait de même, toujours vers l'adresse du compte. Si l'e-mail ne part pas, le
message le dit. Contenu : `src/lib/invitation.ts`. Un
compte ne peut appartenir qu'à une seule entreprise. Il confie une tournée à un chauffeur
depuis la fiche de la tournée.

En se connectant, le chauffeur arrive sur « Ma tournée » : ses tournées du jour et à venir,
arrêt par arrêt, avec l'heure prévue et un bouton de guidage. Il dépose ses notes de frais
(`/frais`), que le dirigeant valide ou refuse, et échange avec lui par messages (`/messages`).
Il ne voit jamais les coûts, les simulations, le carnet ni les véhicules : ce sont les règles
RLS qui le garantissent, pas les écrans. Migration : `0007_chauffeurs.sql`.

Limites connues : pas de photo du ticket sur une note de frais ; un nouveau message s'affiche en
rechargeant la page (une notification prévient sur les téléphones où elles sont activées).

## Tournées, suite (construit)

Plusieurs colis par adresse (la même adresse sur deux lignes fait un arrêt de 2 colis, boutons
+/−), temps de livraison par colis, « Livrer avant » par arrêt (le calcul le respecte autant
que possible, n'écarte jamais l'arrêt et signale le retard), fin de tournée au choix (retour au
départ, autre adresse, dernier arrêt), ordre modifiable à la main et heure de fin estimée.
Migrations : `0008_colis_horaires.sql`, puis `0009_retrait_minutes_par_arret.sql` une fois
la nouvelle version en ligne.

Limites connues : changer l'ordre à la main efface les heures, il faut relancer le calcul
(qui propose alors son propre ordre).

Arrêts livrés ou absents : le chauffeur (ou le dirigeant) appuie sur « Livré », ou sur « Absent »
quand personne ne peut réceptionner. L'heure s'affiche des deux côtés, le résumé compte les colis
absents à replacer, et Google Maps ne reçoit plus que les arrêts restants. Le chauffeur ne peut
changer que ces heures, par la fonction `marquer_arret` (migrations `0010_arrets_livres.sql`,
`0011_arrets_absents.sql`, puis `0012_retrait_cocher_arret.sql` une fois la nouvelle version en
ligne). La fiche de la tournée et l'écran « Ma tournée » du chauffeur se mettent à jour seuls
toutes les 20 secondes tant qu'ils sont affichés (et dès qu'on y revient) : chacun voit les
changements de l'autre sans recharger. Environ 4 Ko par mise à jour pour 3 arrêts.

Hors connexion (option expérimentale `useOffline` de Next, dans `next.config.ts`) : sans réseau,
pages, mises à jour et envois attendent le retour du réseau puis partent seuls ; un bandeau
« Hors connexion » le dit en haut de chaque écran. Risque connu : si le réseau tombe après que
l'envoi a atteint le serveur mais avant sa réponse, Next le renvoie et l'action est faite deux fois.
Sans effet pour « Livré » / « Absent ». Les notes de frais et les messages portent un numéro
d'envoi tiré par le navigateur, unique par personne (`0013_envois_uniques.sql`) : le second envoi est
refusé par la base et l'écran dit « envoyé ». Même chose pour une nouvelle tournée (le dirigeant arrive
sur celle déjà créée) et pour un ajout d'adresses : son numéro est inscrit dans la table `envois` avant
d'écrire, et un renvoi ne double ni les arrêts ni les colis (`0014_envois_tournees.sql`).

Recalcul en cours de tournée : les arrêts livrés ou absents ne partent plus chez Google et gardent
leur place en tête de liste. Le jour même, après l'heure de départ, le calcul repart du dernier
arrêt marqué (à défaut du dépôt), à l'heure du calcul ; un « livrer avant » déjà dépassé passe alors
en tête. Distance, durée et fin ne comptent plus que ce qui reste.

## À faire ensuite

- E-mails : tester un vrai envoi quand Resend sera branché (rappel, invitation, alerte de message).
- Premier essai réel de la lecture des photos (lot 2), quand ANTHROPIC_API_KEY sera dans Vercel.
