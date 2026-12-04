# Site de préinscription – APAS de Velours

Site statique (HTML/CSS/JS, sans installation) :

- **Accueil** : présentation, chiffres 2026, bouton d'adhésion HelloAsso.
- **Programme 2027** : repris de l'affiche Instagram, filtre « Sorties APAS / Partenaires », places restantes.
- **Préinscription** : on coche une ou plusieurs sorties, puis on remplit un seul formulaire.
- **Espace organisateurs** : lien discret « Accès organisateurs » en bas de page, ou adresse du site suivie de `#admin`. Le lien « Organisateurs » n'apparaît dans le menu qu'une fois connecté. On y voit la liste des préinscrits par sortie, statut (à traiter / confirmée / liste d'attente / refusée), ajout et modification des sorties, export CSV pour Excel.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `style.css`, `app.js` | le site |
| `config.js` | **à remplir** : connexion Supabase et coordonnées |
| `data.js` | programme 2027 utilisé en mode démo |
| `supabase.sql` | création de la base, des règles de sécurité et du programme 2027 |

## Mode démo

Sans configuration, le site marche tout de suite, mais les préinscriptions restent **dans le navigateur
de la personne**. Utile pour tester, pas pour l'usage réel.

## Mise en ligne (gratuite)

**Déjà fait (04/12/2026)** : projet Supabase « Organisation APAS DE VELOURS » (organisation
APAS de Velours, Europe), tables, règles de sécurité et programme 2027 installés, `config.js` rempli.
Restent les étapes 3, 4 et 6 ci-dessous.

1. Créer un compte et un projet sur supabase.com (offre gratuite).
2. Dans **SQL Editor**, coller le contenu de `supabase.sql` et l'exécuter.
3. Dans **Authentication > Sign In / Providers**, **désactiver « Allow new users to sign up »**.
   Important : sinon n'importe qui pourrait se créer un compte et lire les inscrits.
4. Dans **Authentication > Users > Add user**, créer un compte pour chaque membre du bureau.
5. Dans **Project Settings > API**, copier l'URL du projet et la clé publique (`anon` / publishable)
   dans `config.js`.
6. Héberger le dossier (Netlify Drop, GitHub Pages, OVH…) : il suffit d'y déposer les fichiers.

## Données personnelles (RGPD)

Le formulaire demande le minimum utile et précise de ne pas détailler d'informations médicales.
Pensez à supprimer les préinscriptions des sorties passées (par exemple chaque fin d'année) et à
désigner une personne du bureau à qui écrire pour demander la suppression de ses données.
