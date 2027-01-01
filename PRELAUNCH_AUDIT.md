# Titou Finder — pré-lancement / staging

Date de mise à jour : 31 décembre 2026  
Branche de travail : `prelaunch-review-20261231` (créée depuis `Staging`)  
Production : aucune fusion dans Staging ni déploiement de l'application. Les migrations FX/A2 et la fonction Edge FX ont toutefois été appliquées au projet Supabase actif, conformément à l'autorisation donnée pour ce chantier.

## Corrections préparées

- Normalisation des numéros de vol pour que `EK0071`, `EK71`, `EK1` et les numéros roster sans préfixe EK correspondent au même profil hôtelier.
- Conservation du profil wildcard `*` pour les destinations où le même hôtel s'applique à tous les vols.
- Lecture des tarifs repas à partir de l'identifiant du profil hôtelier exact, au lieu de l'ancien résolveur limité à l'aéroport.
- Version du script front-end incrémentée dans `index.html` afin d'éviter le cache de l'ancienne logique.
- Migration préparée pour limiter l'accès aux fonctions de résolution des tarifs et retirer l'accès API à `rls_auto_enable()`.
- Correction SQL préparée pour appliquer la même normalisation des numéros de vol dans le calcul serveur des indemnités repas.
- Migration préparée pour rattacher les trois tarifs MXP futurs (01/01/2027) au profil TRIBE / vol 101, au lieu de les laisser orphelins.
- Fonction Edge `daily-fx-rates` déployée en version 7. L'appel Cron est authentifié par un secret conservé dans Vault et vérifié par une RPC réservée à `service_role` ; le catalogue A2 et l'écriture des taux passent par des RPC `SECURITY DEFINER` réservées à `service_role` afin d'éviter les refus 403 de PostgREST.
- Ajout d'un workflow GitHub Actions pour contrôler la syntaxe de `app.js` et vérifier la fonction Edge avec `deno check` à chaque push sur la branche de préparation.
- Contrôle Supabase : retrait confirmé de l'exécution `anon` sur les deux surcharges de `resolve_destination_meal_rate` et sur `rls_auto_enable()` ; les fonctions sensibles restent accessibles uniquement selon leurs rôles prévus.
- Le formulaire de dépenses lit désormais le taux archivé correspondant à la date (ou au dernier jour disponible dans une fenêtre maximale de 7 jours) ; en l'absence de taux, l'Admin doit saisir un taux manuel. Les devises LKR, MUR et SCR ont été ajoutées au sélecteur de dépenses.

## État des données constaté

- 36 profils hôtel / vol.
- 111 lignes de tarifs repas.
- Aucun profil n'est dépourvu de l'un des trois types de repas (petit-déjeuner, déjeuner, dîner).
- Trois tarifs MXP datés du 01/01/2027 n'étaient rattachés à aucun profil ; une migration de rattachement est préparée.
- Les devises de tarifs observées sont AUD, BRL, EUR, GBP, MAD, MUR et SCR.
- Après correction et exécution manuelle réussie de la fonction FX le 31/12/2026, les 48 devises du catalogue A2 disposent toutes d'un taux vers AED au 31/12/2026. La table contient 54 devises distinctes au total (48 A2 + devises configurées supplémentaires). Le fournisseur ne fournit pas d'historique complet ; les dates antérieures au premier taux archivé restent en saisie manuelle.

## Points bloquants avant production

1. **Taux de change** : compléter l'historique FX nécessaire ; la récupération quotidienne est préparée mais nécessite le déploiement de la fonction Edge et la configuration du même secret `FX_CRON_SECRET` / `fx_cron_secret` dans Supabase. Le point d'accès Open Access permet le cache et l'attribution, mais interdit la redistribution des données : vérifier que l'usage privé multi-utilisateur de l'application respecte ces conditions ou choisir une offre/API adaptée avant ouverture à d'autres utilisateurs. L'endpoint Open Access ne fournit pas d'historique ; les dates anciennes sans taux archivé restent en saisie manuelle. Ne pas utiliser un taux actuel pour recalculer une dépense historique.
2. **Authentification Supabase** : activer la protection contre les mots de passe compromis dans les paramètres Auth du projet. Le contrôle Supabase signale qu'elle est désactivée.
3. **Validation fonctionnelle** : tester la connexion Admin / Viewer, l'import CrewPulse, les rotations, les escales, la lecture des tarifs par hôtel, les dépenses, les snapshots et les droits sur un environnement de test.
4. **Validation visuelle iPhone** : vérifier les écrans et interactions sur appareil après déploiement de prévisualisation.
5. **CI** : le workflow GitHub Actions a réussi (`node --check app.js` et `deno check` de la fonction FX) sur le dernier commit vérifié.

## Garde-fous

- Les migrations A2/FX déjà appliquées sont historisées dans ce dossier ; les autres migrations métier restent à auditer avant intégration.
- Cette branche n'est pas la branche `Staging` publiée et ne doit pas être fusionnée avant la validation des points bloquants.
- Ne pas considérer les tests SQL de lecture comme une validation complète du parcours applicatif.
