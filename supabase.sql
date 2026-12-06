-- Base de données du site APAS de Velours (Supabase / PostgreSQL)
-- À coller dans Supabase > SQL Editor, puis "Run".
-- Règles de sécurité :
--   * le public peut LIRE le programme et ENVOYER une préinscription, rien d'autre ;
--   * seuls les comptes du bureau (Authentication > Users) peuvent lire les inscrits,
--     changer les statuts et gérer les sorties.

create table if not exists public.sorties (
  id          uuid primary key default gen_random_uuid(),
  titre       text not null,
  date_debut  date,
  date_fin    date,
  mois        text,                        -- 'AAAA-MM' quand le jour n'est pas encore fixé
  lieu        text,
  type        text not null default 'apas' check (type in ('apas','partenaire')),
  activite    text,
  description text,
  places_max  int check (places_max > 0),
  ouverte     boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.inscriptions (
  id           uuid primary key default gen_random_uuid(),
  sortie_id    uuid not null references public.sorties(id) on delete cascade,
  statut       text not null default 'en_attente'
               check (statut in ('en_attente','validee','liste_attente','refusee')),
  role         text not null check (role in ('accompagne','coequipier','benevole')),
  prenom       text not null check (length(prenom) between 1 and 100),
  nom          text not null check (length(nom) between 1 and 100),
  email        text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  telephone    text not null check (length(telephone) between 8 and 30),
  materiel     text check (length(materiel) <= 100),
  besoins      text check (length(besoins) <= 2000),
  urgence_nom  text check (length(urgence_nom) <= 150),
  urgence_tel  text check (length(urgence_tel) between 8 and 30),
  adherent     boolean not null default false,
  message      text check (length(message) <= 2000),
  mineur       boolean not null default false,
  accord_photo boolean not null default false,
  accord_rgpd  boolean not null check (accord_rgpd),
  created_at   timestamptz not null default now()
);
-- Formulaire simplifié (06/12/2026) : le contact d'urgence est demandé à l'adhésion, plus ici.
alter table public.inscriptions alter column urgence_nom drop not null;
alter table public.inscriptions alter column urgence_tel drop not null;

create index if not exists inscriptions_sortie_idx on public.inscriptions(sortie_id);

alter table public.sorties      enable row level security;
alter table public.inscriptions enable row level security;

-- Programme : lisible par tous, modifiable par le bureau
drop policy if exists "programme public"  on public.sorties;
drop policy if exists "bureau gere sorties" on public.sorties;
create policy "programme public"    on public.sorties for select using (true);
create policy "bureau gere sorties" on public.sorties for all to authenticated using (true) with check (true);

-- Préinscriptions : tout le monde peut en envoyer (statut forcé à 'en_attente', sortie ouverte),
-- seul le bureau peut les lire / modifier / supprimer.
drop policy if exists "envoyer preinscription" on public.inscriptions;
drop policy if exists "bureau lit"     on public.inscriptions;
drop policy if exists "bureau modifie" on public.inscriptions;
drop policy if exists "bureau supprime" on public.inscriptions;
create policy "envoyer preinscription" on public.inscriptions for insert to anon, authenticated
  with check (statut = 'en_attente'
              and exists (select 1 from public.sorties s where s.id = sortie_id and s.ouverte));
create policy "bureau lit"      on public.inscriptions for select to authenticated using (true);
create policy "bureau modifie"  on public.inscriptions for update to authenticated using (true) with check (true);
create policy "bureau supprime" on public.inscriptions for delete to authenticated using (true);

-- Nombre de places prises par sortie (sans exposer qui est inscrit)
create or replace function public.places_prises()
returns table (sortie_id uuid, n int)
language sql stable security definer set search_path = public as $$
  select sortie_id, count(*)::int from inscriptions
  where statut in ('en_attente','validee') group by sortie_id;
$$;
grant execute on function public.places_prises() to anon, authenticated;

-- Programme 2027 (affiche Instagram du 22/11/2026). À lancer une seule fois.
insert into public.sorties (titre, date_debut, date_fin, mois, lieu, type, activite, description) values
 ('La Rochelle',                              '2027-01-23', null, null, null, 'apas', null, null),
 ('Vieux-Boucau',                             '2027-02-27', null, null, null, 'apas', null, null),
 ('Dune du Pilat',                            '2027-02-28', null, null, null, 'apas', null, null),
 ('Île de Ré à vélo',                         '2027-03-20', null, null, null, 'apas', 'Vélo', null),
 ('Route du littoral',                        '2027-04-10', null, null, 'Guéthary – Saint-Jean-de-Luz', 'apas', null, null),
 ('Championnat du monde de joëlettes',        '2027-05-07', null, null, null, 'partenaire', 'Joëlette', null),
 ('Lac de Gaube',                             '2027-05-22', null, null, null, 'apas', null, null),
 ('Dune du Pilat',                            '2027-05-23', null, null, null, 'apas', null, null),
 ('Un Pas Pour l''Autre – 24h Solidaires',    '2027-05-29', '2027-05-30', null, 'Luzé', 'partenaire', 'Course',
   '24 heures sur une boucle de 3,5 km, tous niveaux, de jour comme de nuit, au profit d''APAS de Velours.'),
 ('Lac d''Ayous',                             '2027-06-19', null, null, null, 'apas', null, null),
 ('Vieux-Boucau',                             '2027-07-03', null, null, null, 'apas', null, null),
 ('Parc de l''Hermitage',                     '2027-07-04', null, null, 'Lormont', 'apas', null, null),
 ('Crazy Loops',                              '2027-07-24', '2027-07-25', null, 'Morzine', 'partenaire', 'Trail', null),
 ('Lac de l''Oule',                           '2027-08-21', null, null, null, 'apas', null, null),
 ('Collective Run Charles Perrens',           '2027-09-11', null, null, null, 'partenaire', 'Course', null),
 ('Île de Ré à vélo',                         '2027-09-18', null, null, null, 'apas', 'Vélo', null),
 ('Foulées des Géants – 10 et 20 km',         '2027-09-25', null, null, 'Puy du Fou', 'partenaire', 'Course', null),
 ('La Dyonisienne (marche)',                  '2027-09-26', null, null, null, 'partenaire', 'Marche', null),
 ('Trail du Cassoulet',                       null, null, '2027-10', null, 'partenaire', 'Trail', null),
 ('Challenge Ruban Rose',                     null, null, '2027-10', 'Bordeaux', 'partenaire', 'Course', null),
 ('Mont Errebi',                              null, null, '2027-10', 'Espelette', 'apas', 'Rando', null),
 ('Marathon de Bordeaux – 10, 21 et 42 km',   '2027-11-07', null, null, 'Bordeaux', 'partenaire', 'Course', null),
 ('Saint-Émilion & dégustation',              '2027-11-27', null, null, null, 'apas', null, null),
 ('Dune du Pilat',                            '2027-12-11', null, null, null, 'apas', null, null);
