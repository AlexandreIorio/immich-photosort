# PhotoSort — Mission de développement V1

Construis une PWA auto-hébergée de tri familial pour une instance Immich existante. PhotoSort est un nom de travail. Ce document est autonome et remplace les brouillons antérieurs. Livre une application fonctionnelle, ses migrations, ses tests et ses instructions de déploiement. Travaille dans le dépôt fourni en respectant les instructions locales et les modifications existantes.

Rédige en anglais le code, les commentaires, les noms du schéma, les tests, les logs, les messages de commit et la documentation technique. Externalise les textes de l’interface en français et en anglais. Fais ton compte rendu au demandeur en français.

Commence par les vérifications de la section 9. Utilise uniquement des données synthétiques sur une instance jetable pour les essais. Aucun accès à la photothèque familiale, déploiement réel ou publication publique n’est demandé. Si une capacité distante reste incertaine, isole la fonction concernée, documente sa limite et poursuis le reste du travail.

## 1. Objectif du produit

Construire une PWA auto-hébergée pour PC et Android. Plusieurs membres d’une famille parcourent les albums de leur instance Immich, comparent des prises proches et décident ensemble des photos et vidéos à conserver. Chaque propriétaire peut déléguer la mise à la corbeille de ses médias aux éditeurs des albums où ils figurent.

Le parcours de référence est le suivant. Marie ouvre un album partagé par Julien, marque une photo de Julien à supprimer et poursuit le tri. Julien voit le changement dans la seconde. La photo reste dans Immich jusqu’à validation. Si Julien a autorisé l’application, la photo rejoint sa corbeille. Sinon, la décision reste en attente, même après ajout de sa clé, jusqu’à une nouvelle validation manuelle.

**Invariants**

- Une seule décision par média Immich, commune à tous les albums. Deux fichiers semblables avec des identifiants distincts gardent des décisions distinctes.
- Aucun geste de tri, ajout de clé, délai expiré ou événement de reconnexion ne déclenche une suppression.
- La validation individuelle couvre les marquages du dernier auteur concerné, présentés et confirmés. L’accord collectif couvre le résultat final du cycle de l’album, y compris les changements ultérieurs jusqu’au démarrage du traitement.
- Seule la clé du propriétaire réel peut mettre son média à la corbeille, y compris pour ses propres actions. Aucun repli sur une session ou une clé administrateur.
- PhotoSort ne demande jamais de suppression forcée ni de purge. La récupération dépend des réglages d’Immich, notamment en cas de désactivation du garde-fou décrit en section 6.
- Ne modifier ni favoris ni piles. Ne jamais écrire dans la base Immich. Toute restauration se fait dans Immich.
- Les décisions de conservation persistent après validation.

Hors V1 figurent OIDC, les liens anonymes, le parcours du système de fichiers, le tri hors ligne, la gestion des piles, le déploiement en sous-chemin et la publication du projet.

## 2. Intégration Immich

### Référence et vérification préalable

L’analyse statique porte sur [Immich v4.0.1](https://github.com/immich-app/immich/releases/tag/v4.0.1). Cibler cette version pour la V1. La version exacte du serveur sera détectée à l’exécution. Les routes et comportements ci-dessous sont à vérifier sur cette cible. Aucun essai sur sa photothèque n’a été effectué.

Interroger la version et les capacités au démarrage. Produire une matrice des versions réellement testées. Épingler le [contrat OpenAPI](https://github.com/immich-app/immich/blob/v4.0.1/open-api/immich-openapi-specs.json), générer un client C# reproductible avec NSwag ou équivalent et isoler les adaptations dans Infrastructure. Vérifier les comportements sur une instance jetable avec comptes et médias synthétiques. Désactiver les opérations dont les garanties ne peuvent être établies, avec un diagnostic visible.

| Besoin | API Immich sous /api | Utilisation |
|---|---|---|
| Compatibilité | GET /server/version, /server/features, /server/config | Version, passwordLogin, trash et trashDays |
| Session | POST /auth/login, /auth/validateToken, /auth/logout | Connexion classique, validité, déconnexion |
| Clés | POST /api-keys, GET /api-keys/me, GET /api-keys/{id} | Création, inspection et preuve d’appartenance |
| Cycle de vie | POST /api-keys/{id}/rotate, DELETE /api-keys/{id} | Rotation et révocation avec la session du propriétaire |
| Albums | GET /albums, GET /albums/{id} | Métadonnées et rôles dans albumUsers |
| Albums d’un média | GET /albums?assetId={id} | Albums accessibles à l’appelant uniquement |
| Contenu | GET /timeline/buckets puis /timeline/bucket avec albumId | Charger par périodes, tester la couverture des médias et les limites de pagination |
| Média | GET /assets/{id} | ownerId, owner, dates, EXIF, type, stack, livePhotoVideoId, isTrashed |
| Aperçus | GET /assets/{id}/thumbnail et /assets/{id}/video/playback | Miniatures, aperçu et lecture vidéo |
| Corbeille | DELETE /assets avec corps JSON | Uniquement avec la clé du propriétaire |

Le modèle AlbumResponseDto de cette version ne contient pas de tableau complet des médias. Ne pas déduire l’appartenance d’un média de son seul droit de lecture. Vérifier le couple album et média côté serveur. Ne pas confondre retrait d’un album et mise à la corbeille globale.

Sources complémentaires du serveur Immich examinées pour ces règles :

- [Contrôleur des clés](https://github.com/immich-app/immich/blob/v4.0.1/server/src/controllers/api-key.controller.ts) et [service des clés](https://github.com/immich-app/immich/blob/v4.0.1/server/src/services/api-key.service.ts)
- [Authentification](https://github.com/immich-app/immich/blob/v4.0.1/server/src/services/auth.service.ts) et [albums accessibles](https://github.com/immich-app/immich/blob/v4.0.1/server/src/repositories/album.repository.ts)
- [Visibilité des favoris](https://github.com/immich-app/immich/blob/v4.0.1/server/src/dtos/asset-response.dto.ts#L221) et [traitement de la corbeille](https://github.com/immich-app/immich/blob/v4.0.1/server/src/services/asset.service.ts#L413-L428)

### Identité et sessions

Une instance Immich configurée côté serveur. L’écran de connexion demande l’adresse électronique et le mot de passe Immich. ASP.NET Core transmet les identifiants à Immich, ne conserve jamais le mot de passe et associe la session au userId retourné. Aucun mot de passe local. Respecter les refus, changements de mot de passe requis et restrictions de l’instance.

Conserver le jeton Immich chiffré côté serveur. Utiliser un cookie applicatif opaque, HttpOnly, Secure en HTTPS et SameSite approprié. Protéger les mutations contre les requêtes intersites. Valider l’origine des connexions SignalR. Invalider la session locale, terminer les connexions et révoquer la session Immich correspondante à la déconnexion. Si Immich refuse la session, suspendre les actions et demander la reconnexion sans perdre les décisions.

### Consentement et clés

Expliquer avant activation que tout éditeur autorisé sur un album contenant le média pourra demander sa mise à la corbeille globale. La permission asset.delete couvre potentiellement toute la photothèque du propriétaire et permet aussi de demander une suppression forcée. Les restrictions par album et le refus du mode forcé sont assurés par PhotoSort.

1. Proposer en premier « Générer une clé » après consentement. Utiliser la session du propriétaire et envoyer uniquement les permissions ["asset.delete"] avec un nom identifiable. Capturer le secret à la création.
2. Offrir la saisie manuelle. Pour les deux parcours, appeler GET /api-keys/me avec la clé seule dans x-api-key, sans cookie ni Bearer. Cet endpoint accepte une clé sans permission de lecture supplémentaire.
3. Vérifier l’identifiant retourné par GET /api-keys/{id} avec la session seule. Cette recherche est limitée aux clés du compte. Comparer les identifiants et permissions. Ne jamais se fier au nom de la clé.
4. Refuser une clé invalide, étrangère ou dépourvue du droit de suppression. Pour une clé importée plus permissive, afficher les permissions et le risque, puis exiger la confirmation explicite du propriétaire avant activation. Ne jamais exploiter ces permissions supplémentaires.
5. Chiffrer le secret avec une clé maîtresse persistante séparée de PostgreSQL. Afficher uniquement état, nom, permissions, origine, date et dernière vérification. Ne jamais restituer le secret stocké. Séparer strictement les clients HTTP de session et de clé.
6. Permettre remplacement, retrait local immédiat et renouvellement. Pour une clé générée, proposer la révocation Immich et signaler tout échec distant. Pour une clé importée, le retrait local laisse intactes ses autres utilisations. Recontrôler l’identifiant et les permissions avant traitement. Invalider les autorisations en attente en cas de changement de clé.

### Administration et préférences

Les administrateurs Immich sont administrateurs PhotoSort. Vérifier ce rôle côté serveur pour les réglages globaux. Aucune élévation des droits sur les médias, aucune consultation des secrets d’autrui. Distinguer les paramètres d’administration des réglages personnels et de la configuration Docker.

À la première visite, détecter la langue du navigateur parmi les traductions disponibles. Permettre un choix manuel persistant qui prime ensuite sur la détection. Proposer les thèmes clair, sombre et système, avec système par défaut et application immédiate. Enregistrer côté serveur langue, mode de thème, ordre de tri et réglages de comparaison par utilisateur. Le mode système suit chaque appareil. Traduire aussi les erreurs, avertissements et libellés accessibles.

## 3. Parcours et interface

### Accueil

Afficher les couvertures, le nom, le nombre de médias, le rôle, les participants actifs, la progression et les blocages. Mettre les tris en cours en tête. Proposer une recherche par nom, les onglets Tous, Mes albums, Partagés et les paramètres personnels avec l’état de la clé. Gérer le chargement, les listes vides et les erreurs récupérables.

| Action | Lecteur (viewer) | Éditeur ou propriétaire de l’album (editor, owner) |
|---|---|---|
| Parcourir, comparer, filtrer, voir décisions et compteurs | Oui | Oui |
| Réserver, décider, annuler, réinitialiser | Non | Oui |
| Participer à la validation | Non | Oui |

Afficher « Lecture seule » et appliquer cette matrice côté serveur, y compris pour les actions groupées et SignalR. Le propriétaire de l’album peut différer du propriétaire du fichier.

### Album et tri plein écran

- Deux vues accessibles à tout moment, plein écran et mosaïque. Préserver la position lors du changement de vue.
- Filtres avec compteurs synchronisés : Toutes, À trier par défaut, À conserver, À supprimer, Bloquées. Les blocages sont un sous-ensemble des suppressions. Progression = décisions courantes / médias présents.
- Date de prise de vue croissante par défaut, ordre modifiable et mémorisé. Proposer au minimum l’ordre inverse. Stabiliser les égalités par identifiant. Signaler les dates de remplacement quand la prise de vue est inconnue.
- Afficher le propriétaire réel, la disponibilité de sa clé, la date, les albums visibles, le favori connu, l’auteur et la date de décision, la progression et les participants. Masquer toute référence à un album privé inaccessible.
- Une clé absente n’empêche pas le marquage. Afficher « Le propriétaire n’a pas renseigné de clé. Cette demande restera en attente. »
- Un éditeur peut inverser toute décision, y compris celle d’un autre, ou revenir à non trié. La dernière modification acceptée fixe l’auteur. Une annulation personnelle ne doit jamais écraser une modification ultérieure.
- Mosaïque virtualisée, indicateurs avec texte ou pictogramme pour chaque état et verrou, sélection multiple, comparaison et décisions groupées. Confirmer toute réinitialisation groupée. Permettre la remise à zéro d’un média, d’une sélection, des conservations ou des demandes de suppression d’un album. Signaler l’effet sur les autres albums.

| Interaction tactile | Clavier PC | Résultat |
|---|---|---|
| Balayer vers le haut | ↑ | Conserver |
| Balayer vers le bas | ↓ | Marquer à supprimer |
| Balayer à gauche | → | Suivant sans décision |
| Balayer à droite | ← | Précédent |
| Double appui ou pincement | Boutons de zoom | Agrandir et déplacer |
| Appui bref ou long | I pour les informations | Masquer les commandes ou ouvrir les détails |
| Boutons dédiés | Ctrl+Z, Espace, F | Annuler, lecture/pause, plein écran |

Afficher un retour vert ou rouge progressif et une icône avant relâchement. Un geste interrompu ou trop court ne décide rien. Neutraliser le tri pendant le zoom, la manipulation vidéo ou la saisie. Offrir des boutons accessibles, focus visible et navigation clavier. Prévoir portrait, paysage et écrans larges.

### Médias et comparaison

Prendre en charge photos, vidéos avec son et déplacement temporel, Live Photos, GIF, RAW, HEIC/HEIF et panoramas via les rendus Immich disponibles. Précharger un nombre borné d’aperçus, transmettre les requêtes Range vidéo et afficher une alternative explicite si le format est illisible. Ne jamais étendre implicitement la suppression à une pile ou au composant vidéo lié. Vérifier le cycle de vie des Live Photos sur la version cible.

Entrer en comparaison depuis une sélection en mosaïque ou en ajoutant des médias au fil du tri. Afficher côte à côte, agrandissement individuel, zoom synchronisé optionnel, favoris et décisions individuelles. « Garder la sélection et marquer le reste à supprimer » exige au moins un média retenu et un aperçu du nombre concerné. L’action porte uniquement sur le groupe affiché.

### Suggestions de comparaison

Chaque utilisateur peut désactiver les suggestions et régler séparément les critères suivants. La comparaison manuelle reste disponible.

| Préférence | Défaut | Effet |
|---|---|---|
| Suggestions | Activées | Proposer Comparer ou Continuer dès deux prises compatibles |
| Intervalle maximal | 5 s | Entre prises consécutives |
| Durée maximale | 60 s | Depuis la première prise du groupe |
| Proximité GPS | Activée | Appliquer le seuil aux coordonnées disponibles |
| Distance maximale | 100 m | Seuil inclusif |
| Plusieurs propriétaires | Autorisés | Si désactivé, regrouper par propriétaire réel |

Normaliser les fuseaux et utiliser des dates de prise fiables. Si les coordonnées manquent, conserver le critère temporel sans exclure la photo pour cette absence. Respecter le réglage de propriétaire dans tous les cas. Convention proposée pour éviter une dérive géographique du groupe — comparer chaque position à la première position disponible du groupe. Ne pas utiliser les visages. Ignorer les piles Immich et traiter chaque média accessible séparément. Aucune suggestion ne déclenche de marquage.

### Favoris

Distinguer favori connu, non-favori confirmé et inconnu. Pour un média appartenant à un tiers, un faux potentiellement masqué ne prouve rien. Un favori connu affiche un cœur et un avertissement non bloquant lors du rejet, y compris par lot et en comparaison. Pour un statut inconnu, afficher un indicateur discret et un avertissement groupé au bilan. Aucune confirmation supplémentaire, aucune protection automatique, aucun droit de lecture ajouté pour lever ce doute.

## 4. Collaboration en temps réel

**Décisions validées**

- Chaque décision est enregistrée immédiatement et survit à une fermeture ou un redémarrage. Objectif de visibilité chez les autres participants proche d’une seconde en conditions normales.
- Un participant est un éditeur en train de trier. La simple connexion, la consultation de l’accueil, les paramètres, la lecture seule et le tri dans un album sans interaction ne bloquent personne.
- En mode « À trier », réserver temporairement le média affiché. Proposer aux autres le prochain média disponible, même dans un autre album. Libérer après décision, passage au suivant, sortie ou expiration. Si tout est réservé, distinguer « en cours chez les autres » de « tri terminé ».
- Signaler les présences, réservations, éditions, changements de clé pertinents, validations et progrès du traitement via SignalR. Préférer WebSocket et accepter les transports de secours. Resynchroniser après reconnexion.
- Une personne qui travaille dans un autre album et y a marqué à supprimer un média commun participe à la coordination comme dans le même album. Elle ne doit pas découvrir les albums privés des autres.

**Proposition technique** — PostgreSQL porte l’état durable. Publier les notifications après validation de la transaction. Autoriser chaque abonnement et filtrer les événements selon les accès actuels. Protéger les réservations par une contrainte d’unicité sur le média, un bail renouvelable et une horloge serveur. Distinguer les onglets des utilisateurs pour compter une personne une seule fois. Utiliser une révision par décision. En cas de conflit, recharger la décision récente puis permettre une nouvelle modification volontaire. Une réservation ne donne aucun droit supplémentaire.

## 5. Terminer le tri

### Parcours validé

1. Le bouton **Terminer** ouvre un bilan de l’album. Indiquer le total, les conservations, les médias non triés, les demandes de suppression dont celles de l’utilisateur, les blocages et leurs motifs. Rappeler qu’une mise à la corbeille retire le média de tous les albums. Permettre de reprendre sans traiter.
2. Seul, l’utilisateur confirme le traitement des décisions de l’album. Vérifier les interactions avec d’autres albums avant de le considérer seul.
3. À plusieurs, afficher une fenêtre avec « Attendre que tout le monde ait terminé », « Supprimer uniquement mes marquages » et « Annuler ». Mes marquages désigne les décisions dont je suis le dernier auteur dans le périmètre présenté, indépendamment du propriétaire des fichiers.
4. En mode individuel, traiter uniquement ces décisions après confirmation. Les autres continuent. Actualiser toutes les vues concernées.
5. En mode collectif, enregistrer la validation côté serveur. L’utilisateur peut quitter la page. Quand tous les participants concernés ont explicitement terminé, lancer le traitement collectif une seule fois.
6. Sur l’écran d’attente, afficher le nombre de validations reçues sur le total, les personnes et leurs états, les suppressions possibles et bloquées, la durée d’attente et le décompte avant déconnexion. Permettre d’annuler sa validation et de revenir en édition jusqu’au démarrage effectif. Proposer aussi le passage au traitement individuel.
7. Après 30 secondes sans contact, considérer le participant comme déconnecté. Conserver les décisions. La disparition d’une personne qui n’a pas validé ne vaut jamais accord. Garder la demande suspendue et proposer de reprendre la finalisation à la prochaine ouverture.
8. Afficher la progression puis les réussites, médias déjà absents, blocages et erreurs. Une erreur isolée ne doit pas arrêter les autres médias.

### Portée et moment de la validation

- Exiger une session Immich valide et les droits du rôle concerné au moment de valider. Enregistrer l’accord côté serveur. La personne peut ensuite fermer l’application, se déconnecter ou laisser expirer sa session. Son accord reste valable pour le cycle.
- Prévenir avant accord collectif que les autres peuvent encore ajouter, inverser et retirer des décisions. Le bilan est évolutif. Inclure les nouveaux participants qui commencent effectivement à trier avant le départ du traitement. Une personne qui reprend l’édition après validation doit retirer son accord pour ce cycle.
- Une validation individuelle clôt aussi la participation de son auteur dans l’attente concernée. Si les autres ont déjà validé collectivement, déclencher automatiquement leur traitement résiduel. Ne jamais transformer une série de validations uniquement individuelles en autorisation de traiter les marques d’un tiers.
- Une sortie sans accord laisse la personne attendue même après expiration de sa réservation. À son retour, proposer de reprendre ou de terminer. Les autres gardent la possibilité de traiter uniquement leurs propres marques.
- Dans un autre album, tenir compte des participants au tri ayant marqué à supprimer un média directement commun. L’accord donné dans leur tri compte pour cette dépendance, même si leur propre traitement reste en attente. Aucune transitivité. Présenter l’effet sur les médias partagés sans révéler d’album privé.
- Exemple — X appartient à Vacances et Famille. Y appartient à Famille et Week-end. Marie marque X dans Famille et Paul marque Y dans Week-end. Julien termine Vacances et attend Marie. Dès qu’elle valide, Vacances peut traiter X sans attendre Paul. Y reste hors de ce traitement.

### Concurrence et reprise

Dans une transaction PostgreSQL, sérialiser arrivée, annulation, dernière validation et passage au traitement. Revérifier les participants directs puis figer les identifiants et révisions finales à cet instant. Inclure uniquement les demandes encore courantes du périmètre autorisé. Une conservation remplace tout rejet antérieur. Les nouveaux ajouts après ce point appartiennent au cycle suivant. En individuel, exclure les révisions modifiées depuis le bilan confirmé.

Réserver durablement chaque opération par média et révision, y compris entre albums et entre modes de validation. Protéger la transition vers l’envoi contre une édition concurrente. Si une ligne est déjà en cours d’envoi, l’indiquer et empêcher une écriture contradictoire jusqu’au résultat. Publier les changements après transaction. Un redémarrage restaure les accords et les travaux. En cas de réponse perdue, conserver un état incertain et rapprocher le résultat avec Immich dès qu’une lecture autorisée est possible. Ne jamais réémettre aveuglément une suppression.

## 6. Exécution, persistance et confidentialité

### Contrôles immédiatement avant la mise à la corbeille

1. Au marquage, vérifier côté serveur les droits, le couple album-média et le propriétaire réel via Immich. Enregistrer ce dernier depuis la réponse de confiance. À la validation, vérifier la session et le périmètre accessibles. À l’exécution, exploiter les preuves enregistrées sans exiger de session utilisateur active ni réinterroger les droits de l’auteur. Un retrait de droits après validation ne révoque pas à lui seul l’accord enregistré.
2. Contrôler le cycle, la révision, le consentement et la clé du propriétaire enregistrée côté serveur. Vérifier auprès d’Immich son identifiant et ses permissions au moment du traitement, même si elle apparaissait valide au bilan. Une révocation certaine fait passer son statut à « Pas de clé » et met à jour les marquages concernés dans tous les albums. Une panne réseau ou un refus du proxy reste une erreur distincte.
3. Le réglage administratif global « Exiger une corbeille Immich active » est activé par défaut. Contrôler son activation côté Immich et une durée de rétention strictement positive. Bloquer si le contrôle échoue ou reste indéterminé. Si l’administrateur désactive ce garde-fou, avertir du risque de perte définitive dans les réglages et au bilan. Ne jamais envoyer force=true, même dans ce mode.
4. Envoyer uniquement DELETE /api/assets avec un corps de la forme `{"ids":["<assetId>"],"force":false}`. Interdire au client de choisir force. Isoler les échecs par média. Ne jamais mélanger des propriétaires dans une requête. La restauration se fait dans la corbeille Immich du propriétaire selon sa durée de rétention.
5. Distinguer une absence confirmée d’un accès retiré, d’une panne ou d’une session expirée. Un refus d’accès seul ne prouve pas qu’un fichier a disparu.

| Résultat | État durable attendu |
|---|---|
| Conservé | Garder le marquage global avec auteur et dates, même après validation |
| Corbeille confirmée ou disparition certaine | Nettoyer le marquage et les réservations associés |
| Clé absente, invalide ou révoquée | Garder la demande avec motif visible, attendre une nouvelle validation |
| Échec technique, droit incertain ou traitement ambigu | Conserver la demande, diagnostiquer, éviter le doublon |
| Non trié | Aucun changement |

Un ajout, remplacement ou rétablissement de clé ne relance rien. Toute ligne bloquée exige une nouvelle validation explicite couvrant cette ligne après résolution du blocage. Ne pas recycler un ancien accord en attente pour la traiter. Nettoyer les seules marques effectivement résolues. Une photo restaurée depuis Immich après mise à la corbeille confirmée revient dans « À trier ».

### Modèle de données envisagé

- Utilisateur lié à l’identifiant Immich, préférences, session et expiration, autorisation chiffrée avec origine et identifiant de clé.
- Marquage courant unique par assetId dans l’instance. Champs envisagés : ownerId, decision, markedBy, markedAt, albumId d’origine, validatedAt, validatedBy, error, révision. Distinguer la décision du motif de blocage. Rattacher les accords à un cycle et à leurs auteurs.
- Sessions de tri, présences, réservations, validations et lignes de traitement. Conserver uniquement les informations utiles à la reprise et à la déduplication.
- La date de dernier tri peut être obtenue depuis les marquages conservés. Aucun tag Immich requis. Un album de 500 médias conservés enrichi de 50 nouvelles photos propose les 50 nouvelles dans « À trier », sauf celles déjà décidées ailleurs.

### Logs validés

Logs techniques compatibles Docker et journal des opérations. Niveau minimal par défaut avec statistiques et erreurs, standard avec participants et albums, détaillé avec identifiants des médias, propriétaires et auteurs. Rétention configurable de 30 jours par défaut et purge automatique. Exclure mots de passe, clés, jetons, cookies, en-têtes sensibles, corps d’authentification et copies des médias. Vérifier aussi les journaux du proxy. Pas d’historique permanent de toutes les inversions de décision.

Utiliser Serilog dans ASP.NET Core avec sortie console structurée en anglais, niveau technique configurable et identifiant de corrélation par opération. Distinguer le niveau technique du niveau de détail métier. Appliquer la purge au journal applicatif et documenter la rotation séparée des logs du moteur Docker. Conserver les identités nécessaires aux accords actifs et à la reprise, puis limiter leur conservation selon la politique de rétention.

## 7. Architecture et exploitation

| Domaine | Choix retenu ou adaptation proposée |
|---|---|
| Frontend retenu | Angular, TypeScript strict, Tailwind CSS et DaisyUI, PWA PC et Android |
| Backend retenu | C#, ASP.NET Core Web API, SignalR, PostgreSQL |
| Architecture validée | Monolithe modulaire, code sous src, Dockerfile et docker-compose.yml à la racine |
| Tests | NUnit pour le backend, Playwright pour les parcours, Vitest envisagé pour Angular, Testcontainers pour PostgreSQL |
| Adaptations proposées | Angular Signals, HttpClient et RxJS, Pointer Events ou Use Gesture Vanilla, CSS et animations du navigateur |
| Accès et traitements proposés | EF Core avec Npgsql, migrations versionnées, client C# généré, BackgroundService avec travaux durables |

Conserver les technologies retenues. Les bibliothèques proposées peuvent être adaptées avec justification. Privilégier les versions supportées et .NET LTS. Organisation convenue :

~~~text
/
├── src/
│   ├── frontend/src/app/
│   │   ├── core/
│   │   ├── shared/
│   │   └── features/
│   │       ├── authentication/
│   │       ├── albums/
│   │       ├── sorting/
│   │       ├── comparison/
│   │       ├── collaboration/
│   │       ├── validation/
│   │       └── settings/
│   └── backend/
│       ├── Api/
│       ├── Application/
│       ├── Domain/
│       └── Infrastructure/
├── tests/
│   ├── Unit/
│   ├── Integration/
│   └── E2E/
├── docs/
├── .github/
├── .dockerignore
├── .gitignore
├── .env.example
├── docker-compose.yml
├── Dockerfile
└── README.md
~~~

**Docker** — Compiler en plusieurs étapes. Une image PhotoSort sert Angular, l’API et SignalR depuis ASP.NET Core sur la même origine. Fournir un second conteneur PostgreSQL dédié et permettre une base externe. Documenter migrations, volumes persistants, sauvegarde et restauration des données et des clés de chiffrement, contrôles de santé et démarrage après panne.

**Réseau** — Servir à la racine d’un domaine ou sous-domaine. Supporter HTTPS et WebSocket derrière un reverse proxy. Limiter la confiance accordée aux en-têtes entrants aux proxys configurés. Le routage relève du reverse proxy.

**En-têtes sortants** — Configurer uniquement via Docker une liste libre de paires clé/valeur destinée aux appels serveur vers l’origine Immich configurée, y compris authentification, API, miniatures et vidéos. Proposer IMMICH_CUSTOM_HEADERS au format objet JSON et une variante de lecture par fichier Docker Secret. Exemple de noms pour Cloudflare Access — CF-Access-Client-Id et CF-Access-Client-Secret. Aucun secret réel dans les exemples. Valider les noms et valeurs, empêcher le remplacement des en-têtes réservés à l’authentification Immich, refuser les redirections qui transmettraient des secrets à une autre origine. Ne jamais renvoyer ces valeurs au navigateur ou aux logs.

**PWA** — Installation PC et Android, mode connecté uniquement. Lors d’une coupure, suspendre les actions et distinguer une décision en attente d’une décision enregistrée. À la reconnexion, réconcilier avec le serveur avant reprise automatique du tri. Limiter le cache durable aux ressources statiques publiques.

## 8. Critères d’acceptation

Ces tests sont à réaliser et à documenter. Utiliser une instance isolée avec des médias jetables. Prévoir trois éditeurs, un lecteur, trois albums avec un média commun et un album privé.

| Scénario | Résultat à vérifier |
|---|---|
| Un lecteur appelle directement une action d’édition | Refus côté serveur, aucun verrou ni participation |
| Clé valide appartenant à un autre compte | Import refusé même si son nom et ses permissions conviennent |
| Deux appareils ouvrent simultanément le même tri | Réservations distinctes, changements visibles dans la seconde en réseau normal |
| Un utilisateur inverse une décision pendant un autre tri | Cohérence dans les deux albums et annulation obsolète sans effet destructif |
| Une favorite est incluse dans un lot | Avertissement informatif sans interruption |
| Le propriétaire n’a pas fourni de clé puis en ajoute une | La marque reste, aucune suppression avant une nouvelle validation |
| Deux validations concurrentes sur un média commun | Une seule action distante effective |
| Dernier participant déconnecté sans valider | Décompte de 30 secondes, traitement suspendu, reprise possible |
| Validation annulée avant traitement | Retour en édition sans mise à la corbeille |
| Session expirée avant validation | Refuser l’accord et proposer la reconnexion |
| Corbeille désactivée ou durée nulle | Blocage par défaut, dérogation administrateur signalée, force toujours faux |
| Succès, absence et erreur dans le même cycle | Résultats distincts, conservation des seules demandes non résolues |
| Redémarrage après réponse Immich perdue | Réconciliation sans suppression répétée |
| Comparaison entre propriétaires et albums privés | Aucune fuite de nom d’album ni faux statut de favori |
| PWA derrière proxy, perte de WebSocket puis reconnexion | Transport de secours, état rechargé, ni doublon ni fuite de secret |
| Julien valide 20 rejets puis Marie en ajoute 10 et termine | Les 30 sont éligibles. Si un rejet devient une conservation avant départ, seuls 29 le restent |
| Julien valide collectivement ses 12 marques et Marie termine individuellement avec 8 | Traiter les 8 puis les 12 sans nouvelle demande ni doublon |
| Paul commence à trier pendant l’attente, puis perd la connexion | Attendre Paul. Un simple visiteur dans la même situation ne bloque rien |
| Chaîne Vacances, Famille, Week-end | Julien attend Marie uniquement. Aucune action sur Y depuis Vacances |
| Déconnexion de tous après accord valide | Traitement possible avec les seules clés des propriétaires, sans session active |
| Clé importée trop permissive | Avertissement et consentement explicite indispensables |
| Clé révoquée après le bilan puis remplacée | « Pas de clé » au traitement, aucune reprise automatique après remplacement |
| Média restauré et album enrichi | Média restauré et nouvelles prises sans décision visibles dans « À trier ». Les conservations persistent |
| Comparaison aux seuils puis juste au-delà | Vérifier 5 s, 60 s et 100 m, GPS absent, plusieurs propriétaires, réglages modifiés et suggestions coupées |
| Deux appareils et deux utilisateurs | Langue et thème propres au compte, changement immédiat, mode système local |
| Proxy avec en-têtes personnalisés | En-têtes reçus par la seule origine prévue, aucune valeur secrète dans les logs ni côté navigateur |
| Une décision est envoyée pendant une coupure | Après reprise, le serveur fait foi et aucun geste n’est rejoué en double |

## 9. Ordre de réalisation et livrables

1. **Vérifier le contrat Immich.** Lire le dépôt cible, créer une instance d’essai isolée, épingler le contrat, documenter les capacités par version. Tester le rattachement des clés, les droits en album partagé, les favoris masqués, la pagination et la corbeille avec une clé limitée à asset.delete. Vérifier ce que prouve réellement la réponse de suppression. Examiner les Live Photos, médias empilés, bibliothèques externes et fichiers restaurés. Si la réponse ne prouve pas le succès, garder la ligne incertaine sans augmenter les droits de la clé.
2. **Installer le socle.** Livrer le monolithe modulaire, PostgreSQL, migrations, Serilog, Docker, authentification, préférences, autorisations et gestion chiffrée des clés. Tester leur révocation sur des comptes jetables.
3. **Livrer le tri sans envoi à la corbeille.** Réaliser l’accueil, la consultation, les gestes, la mosaïque, les vidéos, les comparaisons et les marques persistantes. Mesurer le chargement et la navigation sur un grand album. Vérifier les deux langues et les thèmes sur PC et Android.
4. **Ajouter la collaboration.** Implémenter SignalR, réservations, révisions, bilans, états d’attente et arbitrage transactionnel. Tester plusieurs navigateurs, les trois albums et les courses entre validation, édition, annulation et déconnexion avec un adaptateur de suppression simulé.
5. **Brancher le traitement réel en environnement isolé.** Vérifier les contrôles de la section 6, les erreurs partielles, les redémarrages et l’absence de double envoi. Ne jamais tester sur des données personnelles.
6. **Finaliser et livrer.** Exécuter les tests unitaires, d’intégration et de bout en bout. Vérifier une installation neuve par Compose et le mode PostgreSQL externe. Fournir le code, les fichiers Docker, un exemple de configuration sans secrets, les migrations, les tests reproductibles et un README en anglais couvrant installation, proxy, mises à jour, sauvegarde et restauration. Indiquer dans le compte rendu les commandes exécutées, résultats, versions réellement testées, hypothèses restantes et limites connues.

### Points à documenter dans les choix d’implémentation

- Pour une décision partagée, distinguer l’album d’origine, l’album de validation et le propriétaire du fichier. Conserver les preuves d’appartenance nécessaires pendant le tri. Si une appartenance n’a jamais été établie, ne pas inclure la ligne. Une modification externe après validation peut ne pas être observable sans session. Documenter cette limite.
- Un accusé de réception HTTP perdu ne permet pas toujours de savoir si Immich a traité une demande. Distinguer une mise à la corbeille confirmée, un échec certain et un résultat à vérifier dans l’interface et dans les tests.
- Le paramètre de corbeille désactivable limite la garantie de récupération. Le signaler clairement dans la documentation d’exploitation. Ne jamais ajouter de fonction de suppression forcée.
