# Titou Finder — pré-lancement / staging

Date de l'audit : 31 décembre 2026  
Branche de travail : `prelaunch-review-20261231` (créée depuis `Staging`)  
Production : aucune fusion, aucun déploiement, aucune migration appliquée pendant cet audit.

## Corrections préparées

- Normalisation des numéros de vol pour que `EK0071`, `EK71`, `EK1` et les numéros roster sans préfixe EK correspondent au même profil hôtelier.
- Conservation du profil wildcard `*` pour les destinations où le même hôtel s'applique à tous les vols.
- Lecture des tarifs repas à partir de l'identifiant du profil hôtelier exact, au lieu de l'ancien résolveur limité à l'aéroport.
- Version du script front-end incrémentée dans `index.html` afin d'éviter le cache de l'ancienne logique.
- Migration préparée pour limiter l'accès aux fonctions de résolution des tarifs et retirer l'accès API à `rls_auto_enable()`.
- Correction SQL préparée pour appliquer la même normalisation des numéros de vol dans le calcul serveur des indemnités repas.
- Migration préparée pour rattacher les trois tarifs MXP futurs (01/01/2027) au profil TRIBE / vol 101, au lieu de les laisser orphelins.
- Fonction Edge préparée pour collecter chaque jour les taux AED de toutes les devises de dépenses et de tarifs repas ; migration Cron préparée, protégée par un secret Vault.
- Ajout d'un workflow GitHub Actions pour contrôler la syntaxe de `app.js` et vérifier la fonction Edge avec `deno check` à chaque push sur la branche de préparation.
- Le formulaire de dépenses lit désormais le taux archivé correspondant à la date (ou au dernier jour disponible dans une fenêtre maximale de 7 jours) ; en l'absence de taux, l'Admin doit saisir un taux manuel. Les devises LKR, MUR et SCR ont été ajoutées au sélecteur de dépenses.

## État des données constaté

- 36 profils hôtel / vol.
- 111 lignes de tarifs repas.
- Aucun profil n'est dépourvu de l'un des trois types de repas (petit-déjeuner, déjeuner, dîner).
- Trois tarifs MXP datés du 01/01/2027 n'étaient rattachés à aucun profil ; une migration de rattachement est préparée.
- Les devises de tarifs observées sont AUD, BRL, EUR, GBP, MAD, MUR et SCR.
- Des taux EUR/AED et MAD/AED existent ; aucun taux AUD/AED, BRL/AED, GBP/AED, MUR/AED ou SCR/AED n'a été trouvé dans la table FX au moment de l'audit. Aucun frais enregistré n'était présent dans le roster au moment de la vérification.

## Points bloquants avant production

1. **Taux de change** : compléter l'historique FX nécessaire ; la récupération quotidienne est préparée mais nécessite le déploiement de la fonction Edge et la configuration du même secret `FX_CRON_SECRET` / `fx_cron_secret` dans Supabase. Le point d'accès Open Access permet le cache et l'attribution, mais interdit la redistribution des données : vérifier que l'usage privé multi-utilisateur de l'application respecte ces conditions ou choisir une offre/API adaptée avant ouverture à d'autres utilisateurs. L'endpoint Open Access ne fournit pas d'historique ; les dates anciennes sans taux archivé restent en saisie manuelle. Ne pas utiliser un taux actuel pour recalculer une dépense historique.
2. **Authentification Supabase** : activer la protection contre les mots de passe compromis dans les paramètres Auth du projet. Le contrôle Supabase signale qu'elle est désactivée.
3. **Validation fonctionnelle** : tester la connexion Admin / Viewer, l'import CrewPulse, les rotations, les escales, la lecture des tarifs par hôtel, les dépenses, les snapshots et les droits sur un environnement de test.
4. **Validation visuelle iPhone** : vérifier les écrans et interactions sur appareil après déploiement de prévisualisation.
5. **CI** : le workflow GitHub Actions a réussi (`node --check app.js` et `deno check` de la fonction FX) sur le dernier commit vérifié.

## Garde-fous

- Les migrations présentes dans ce dossier sont préparées mais non appliquées à la base active.
- Cette branche n'est pas la branche `Staging` publiée et ne doit pas être fusionnée avant la validation des points bloquants.
- Ne pas considérer les tests SQL de lecture comme une validation complète du parcours applicatif.
