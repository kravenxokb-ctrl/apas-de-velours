// Configuration du site APAS de Velours
// -------------------------------------
// Laissez supabaseUrl vide pour utiliser le MODE DÉMO : les inscriptions sont
// alors gardées uniquement dans ce navigateur (utile pour tester, pas pour de vrai).
// Pour la mise en ligne, créez un projet Supabase, exécutez supabase.sql,
// puis copiez ici l'URL du projet et sa clé publique ("anon" / "publishable").
window.APAS_CONFIG = {
  supabaseUrl: "https://wcaytbwfwrekcdnrrbmr.supabase.co",
  supabaseAnonKey: "sb_publishable_FpZrtzI9uKNw_2IFkK7FuQ_ilHnB8mY",   // clé publique : peut figurer dans le site

  contact: {
    email: "apasdevelours33@gmail.com",
    telephone: "07 83 99 47 05",
    instagram: "apasdevelours33",
    adhesion: "https://www.helloasso.com/associations/apas-de-velours/adhesions/adhesion"
  }
};
