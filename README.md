# Bot Discord FIB — Mirano RP

Bot Discord en français destiné à la gestion RP du Federal Investigation Bureau. Le projet utilise Node.js 22, Discord.js 14 et une base JSON persistante. Aucune interface web n’est requise.

## Fonctions

- Dispatch quotidien à 19 h, heure `Europe/Paris`, pour le rassemblement de 20 h 30. L’état de pause et la date du dernier envoi sont persistés dans SQLite : un redémarrage ne crée pas de doublon. Si le bot redémarre entre 19 h et 20 h 30, l’annonce du jour est rattrapée. `/dispatch test` n’inscrit pas l’envoi comme annonce quotidienne.
- Panneau de candidature, tickets privés avec accès candidat/recruteurs/direction, fermeture contrôlée et formulaire en deux modals. Les décisions (accepter, refuser, entretien) contrôlent les rôles, historisent la décision et notifient le candidat par DM.
- Dossiers agents et historique des promotions/mesures disciplinaires, enquêtes, opérations, rapports d’intervention, pointage des services et demandes de mandats RP avec boutons de décision réservés à la direction.
- Journal JSON et envoi dans le salon de logs configuré. Sauvegardes automatiques du fichier de données, avec conservation des 30 sauvegardes les plus récentes.

## Prérequis

- Node.js 22 ou supérieur et npm.
- Une application et un bot créés dans le [portail développeur Discord](https://discord.com/developers/applications).
- Le bot invité sur le serveur avec les permissions `View Channels`, `Send Messages`, `Read Message History`, `Manage Channels`, `Manage Roles` (pour créer les permissions de tickets et attribuer le rôle automatique), et `Use Application Commands`. Activez l’intent privilégié **Server Members Intent** dans le portail Discord pour l’accueil et le rôle automatique.
- Le rôle du bot doit être placé au-dessus des rôles qu’il doit appliquer dans les overwrites de tickets.

## Installation Windows 11 / Windows Server

Depuis PowerShell dans le dossier du projet :

```powershell
Copy-Item .env.example .env
notepad .env
npm install
npm run deploy
npm start
```

Renseignez dans `.env` :

- `DISCORD_TOKEN` : jeton du bot, gardé secret.
- `DISCORD_CLIENT_ID` : identifiant de l’application.
- `DISCORD_GUILD_ID` : identifiant du serveur Mirano RP.
- `FIB_COMMAND_ROLE_ID` : identifiant de l’unique rôle autorisé à exécuter les commandes slash. Ce rôle dispose des permissions de commande et doit être défini avant le premier démarrage.
- `DISPATCH_CHANNEL_ID` : salon des annonces dispatch (peut aussi être configuré avec `/dispatch config`).
- `REGULATIONS_CHANNEL_ID` : salon où le règlement interne du FIB est publié automatiquement une fois.
- `REGULATIONS_TEXT` : texte du règlement (facultatif ; les règles internes par défaut sont publiées si la valeur est vide).
- `WELCOME_CHANNEL_ID` : salon où le bot accueille les nouveaux membres.
- `AUTO_ROLE_ID` : rôle attribué automatiquement aux nouveaux membres.
- `TICKET_CATEGORY_ID` : catégorie où créer les tickets privés.
- `TICKET_RECRUITER_ROLE_ID` et `TICKET_DIRECTION_ROLE_ID` : rôles autorisés à voir et traiter les tickets.
- `RECRUITMENT_CHANNEL_ID` : salon texte du panneau de candidature (facultatif ; `/recrutement config` le définit aussi).
- `DB_PATH="./data/fib.json"` : emplacement de la base JSON persistante.
- `TIMEZONE="Europe/Paris"` : fuseau du dispatch.
- `BACKUP_DIR` et `BACKUP_INTERVAL_HOURS` : dossier et fréquence des sauvegardes.

La base JSON et ses dossiers sont créés au premier démarrage. Les commandes sont enregistrées au niveau du serveur fourni dans `DISCORD_GUILD_ID`.

## Première configuration Discord

1. Renseignez `FIB_COMMAND_ROLE_ID` et les salons/rôles souhaités dans `.env`, activez Server Members Intent, puis lancez le bot. Le bot attribue `AUTO_ROLE_ID`, publie l’accueil et poste le règlement dans `REGULATIONS_CHANNEL_ID`. Le règlement n’est renvoyé que si son message antérieur a été supprimé.
2. Exécutez `/fib setup` avec le rôle d’exécution choisi parmi Agents, Recruteurs, Superviseurs ou Direction et, si souhaité, le salon de logs. Un seul rôle Discord peut exécuter les commandes slash.
3. Configurez le dispatch avec `/dispatch config`, en choisissant un salon texte et le rôle à mentionner.
4. Configurez le recrutement avec `/recrutement config`, en choisissant le salon du panneau, la catégorie des tickets et les rôles recruteurs/direction.
5. Publiez le panneau avec `/recrutement panneau`.
6. Ajoutez les agents avec `/agent ajouter`. Fournissez leur compte Discord dès la création ou liez-le ensuite avec `/agent modifier`. Le pointage de service vérifie cette liaison.

Le message dispatch affiche les boutons **✅ Présent**, **❌ Absent** et **⌛ En retard**. Un agent ne peut avoir qu’un état par jour ; un nouveau clic remplace son pointage précédent et les compteurs du message sont actualisés.

Les salons de logs enregistrent l’historique des actions sensibles. Les catégories de ticket sont visibles par le candidat concerné, les rôles configurés et le bot. Les réponses de candidature et les décisions restent également en base même si les messages sont supprimés.

## Commandes principales

Toutes les commandes sont des commandes slash en français. `/fib help` affiche le résumé dans Discord.

- `/dispatch config|annoncer|test|pause|reprendre`
- `/recrutement config|panneau`
- `/agent ajouter|retirer|consulter|modifier|promouvoir|sanctionner|liste`
- `/dossier creer|modifier|consulter|cloturer|liste|operation_creer|operation_modifier|operation_consulter|operation_liste`
- `/rapport creer|consulter|liste`
- `/service commencer|terminer|statut|historique`
- `/mandat demander|consulter|liste`
- `/fib setup|config|help`

Les matricules, statuts et textes de dossiers sont des données RP et ne remplacent pas les décisions ou procédures du serveur.

## Exploitation

- `npm start` lance le client et les tâches planifiées. Pour démarrer automatiquement après redémarrage Windows, configurez le Gestionnaire des tâches pour lancer `npm start` au démarrage du système avec le dossier du projet comme répertoire de travail. Une exécution sous un gestionnaire de processus Windows compatible est aussi possible.
- La base contient les candidatures, tickets, agents, enquêtes, opérations, rapports, services, mandats et journaux. Protégez `data/fib.json`, `.env` et `backups/` avec les ACL du compte de service.
- Les DM Discord peuvent être désactivés par les paramètres de confidentialité du destinataire. Le bot conserve alors quand même la décision dans son journal et le ticket.
- Pour mettre à jour les commandes après modification de leur définition, relancez `npm run deploy`.

## Validation locale

```powershell
npm run check
```

Le bot ne peut pas être connecté à un serveur réel sans jeton Discord, identifiants d’application et rôles/salons configurés. Ces valeurs restent dans `.env` et ne sont pas incluses au dépôt.
