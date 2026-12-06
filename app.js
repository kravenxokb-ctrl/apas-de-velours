(() => {
"use strict";

const CFG = window.APAS_CONFIG || {};
const MODE_DEMO = !CFG.supabaseUrl || !CFG.supabaseAnonKey;

const STATUTS = {
  en_attente: "À traiter",
  validee: "Place confirmée",
  liste_attente: "Liste d'attente",
  refusee: "Refusée / annulée"
};
const CHAMPS_DETAIL = ["rendez_vous", "horaires", "distance", "niveau", "tarif", "lien"];
const ROLES = { accompagne: "Personne accompagnée", coequipier: "Coéquipier·e", benevole: "Bénévole" };

// ---------- utilitaires ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const parseJour = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
const fmtJour = (iso, opts) => parseJour(iso).toLocaleDateString("fr-FR", opts || { weekday: "short", day: "numeric", month: "long" });
const fmtMois = (ym) => { const [y, m] = ym.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString("fr-FR", { month: "long", year: "numeric" }); };
const moisDe = (s) => (s.date_debut || "").slice(0, 7) || s.mois || "0000-00";
const cleTri = (s) => s.date_debut || ((s.mois || "9999-99") + "-99");

function libelleDate(s) {
  if (!s.date_debut) return s.mois ? "Date à préciser" : "Date à venir";
  if (s.date_fin && s.date_fin !== s.date_debut) {
    return `${fmtJour(s.date_debut, { weekday: "short", day: "numeric" })} – ${fmtJour(s.date_fin)}`;
  }
  return fmtJour(s.date_debut);
}
function estPassee(s) {
  const fin = s.date_fin || s.date_debut;
  if (!fin) return false;
  const auj = new Date(); auj.setHours(0, 0, 0, 0);
  return parseJour(fin) < auj;
}

// ---------- stockage : démo (navigateur) ----------
const Demo = {
  _get(k, def) { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } },
  _set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
  async listSorties() {
    let s = this._get("apas_sorties", null);
    if (!s) {
      s = (window.APAS_PROGRAMME || []).map(x => ({ ouverte: true, places_max: null, lieu: "", activite: "", description: "", date_fin: null, mois: null, date_debut: null, ...x }));
      this._set("apas_sorties", s);
    }
    return s;
  },
  async placesPrises() {
    const res = {};
    for (const i of this._get("apas_inscriptions", [])) {
      if (i.statut === "en_attente" || i.statut === "validee") res[i.sortie_id] = (res[i.sortie_id] || 0) + 1;
    }
    return res;
  },
  async creerInscriptions(rows) {
    const all = this._get("apas_inscriptions", []);
    rows.forEach(r => all.push({ id: uid(), created_at: new Date().toISOString(), statut: "en_attente", ...r }));
    this._set("apas_inscriptions", all);
  },
  async estConnecte() { return true; },
  async login() {}, async logout() {},
  async listInscriptions() { return this._get("apas_inscriptions", []); },
  async majStatut(id, statut) {
    const all = this._get("apas_inscriptions", []);
    const i = all.find(x => x.id === id); if (i) i.statut = statut;
    this._set("apas_inscriptions", all);
  },
  async enregistrerSortie(s) {
    const all = await this.listSorties();
    if (s.id) { const k = all.findIndex(x => x.id === s.id); all[k] = { ...all[k], ...s }; }
    else all.push({ ...s, id: uid() });
    this._set("apas_sorties", all);
  },
  async supprimerSortie(id) {
    this._set("apas_sorties", (await this.listSorties()).filter(x => x.id !== id));
    this._set("apas_inscriptions", this._get("apas_inscriptions", []).filter(x => x.sortie_id !== id));
  }
};

// ---------- stockage : Supabase (API REST, sans bibliothèque) ----------
const Supa = {
  url: (CFG.supabaseUrl || "").replace(/\/$/, ""),
  get token() { return sessionStorage.getItem("apas_token"); },
  async req(path, { method = "GET", body, prefer, auth = false } = {}) {
    const headers = { apikey: CFG.supabaseAnonKey, "Content-Type": "application/json" };
    if (auth && this.token) headers.Authorization = "Bearer " + this.token;
    if (prefer) headers.Prefer = prefer;
    const r = await fetch(this.url + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401 && auth) { sessionStorage.removeItem("apas_token"); throw new Error("SESSION"); }
    if (!r.ok) throw new Error((await r.text()) || r.statusText);
    return r.status === 204 || r.headers.get("content-length") === "0" ? null : r.json().catch(() => null);
  },
  async listSorties() { return this.req("/rest/v1/sorties?select=*", { auth: !!this.token }); },
  async placesPrises() {
    const rows = await this.req("/rest/v1/rpc/places_prises", { method: "POST", body: {} });
    return Object.fromEntries((rows || []).map(r => [r.sortie_id, r.n]));
  },
  async creerInscriptions(rows) {
    await this.req("/rest/v1/inscriptions", { method: "POST", body: rows, prefer: "return=minimal" });
  },
  async estConnecte() { return !!this.token; },
  async login(email, password) {
    const r = await fetch(this.url + "/auth/v1/token?grant_type=password", {
      method: "POST", headers: { apikey: CFG.supabaseAnonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error_description || j.msg || "Identifiants incorrects");
    sessionStorage.setItem("apas_token", j.access_token);
  },
  async logout() { sessionStorage.removeItem("apas_token"); },
  async listInscriptions() { return this.req("/rest/v1/inscriptions?select=*&order=created_at", { auth: true }); },
  async majStatut(id, statut) {
    await this.req(`/rest/v1/inscriptions?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", body: { statut }, auth: true, prefer: "return=minimal" });
  },
  async enregistrerSortie(s) {
    if (s.id) await this.req(`/rest/v1/sorties?id=eq.${encodeURIComponent(s.id)}`, { method: "PATCH", body: s, auth: true, prefer: "return=minimal" });
    else { const { id, ...rest } = s; await this.req("/rest/v1/sorties", { method: "POST", body: rest, auth: true, prefer: "return=minimal" }); }
  },
  async supprimerSortie(id) {
    await this.req(`/rest/v1/sorties?id=eq.${encodeURIComponent(id)}`, { method: "DELETE", auth: true, prefer: "return=minimal" });
  }
};

const DB = MODE_DEMO ? Demo : Supa;

// ---------- état ----------
let sorties = [];
let places = {};
let filtre = "all";
const selection = new Set();

// ---------- liens de contact ----------
function remplirContacts() {
  const c = CFG.contact || {};
  ["lien-adhesion-hero", "lien-adhesion-steps", "lien-adhesion-form"].forEach(id => { const a = document.getElementById(id); if (a) a.href = c.adhesion || "#"; });
  $("#c-mail").href = "mailto:" + c.email; $("#c-mail strong").textContent = c.email;
  $("#c-tel").href = "tel:" + (c.telephone || "").replace(/\s/g, ""); $("#c-tel strong").textContent = c.telephone;
  const insta = "https://www.instagram.com/" + c.instagram + "/";
  $("#c-insta").href = insta; $("#c-insta strong").textContent = "@" + c.instagram;
  $$(".lien-insta").forEach(a => a.href = insta);
  $$(".insta-handle").forEach(s => s.textContent = c.instagram);
}

// ---------- programme public ----------
function restantes(s) {
  if (!s.places_max) return null;
  return Math.max(0, s.places_max - (places[s.id] || 0));
}

function rendreProgramme() {
  const visibles = sorties
    .filter(s => !estPassee(s))
    .filter(s => filtre === "all" || s.type === filtre)
    .sort((a, b) => cleTri(a).localeCompare(cleTri(b)));

  const parMois = new Map();
  visibles.forEach(s => { const m = moisDe(s); if (!parMois.has(m)) parMois.set(m, []); parMois.get(m).push(s); });

  const el = $("#liste-sorties");
  if (!visibles.length) { el.innerHTML = '<p class="empty">Aucune sortie à venir pour le moment.</p>'; return; }

  el.innerHTML = [...parMois].map(([m, list]) => `
    <div class="month">
      <h3>${m === "0000-00" ? "Date à venir" : esc(fmtMois(m))}</h3>
      <div class="cards">${list.map(carte).join("")}</div>
    </div>`).join("");
}

function carte(s) {
  const r = restantes(s);
  let placesTxt = "", cls = "";
  if (!s.ouverte) { placesTxt = "Préinscriptions fermées"; cls = "complet"; }
  else if (r === 0) { placesTxt = "Complet · liste d'attente"; cls = "complet"; }
  else if (r !== null) { placesTxt = `${r} place${r > 1 ? "s" : ""} restante${r > 1 ? "s" : ""}`; cls = r <= 3 ? "peu" : ""; }
  else placesTxt = "Places limitées";
  const sel = selection.has(s.id);
  return `
  <article class="card ${sel ? "selected" : ""}" data-id="${esc(s.id)}">
    <span class="card-date">${esc(libelleDate(s))}</span>
    <h4>${esc(s.titre)}</h4>
    ${s.lieu ? `<p class="lieu">${esc(s.lieu)}</p>` : ""}
    <div class="tags">
      ${s.type === "partenaire" ? '<span class="tag tag-partenaire">Partenaire</span>' : '<span class="tag">Sortie APAS</span>'}
      ${s.activite ? `<span class="tag">${esc(s.activite)}</span>` : ""}
    </div>
    ${s.description ? `<p class="desc">${esc(s.description)}</p>` : ""}
    <button type="button" class="link-detail" data-detail="${esc(s.id)}">+ de détails</button>
    <div class="card-foot">
      <span class="places ${cls}">${placesTxt}</span>
      ${s.ouverte ? `<label class="select-toggle"><input type="checkbox" data-select="${esc(s.id)}" ${sel ? "checked" : ""}> ${sel ? "Choisie" : "Choisir"}</label>` : ""}
    </div>
  </article>`;
}

// ---------- fiche détaillée ----------
const TEXTE_TYPE = {
  apas: "Sortie organisée par APAS de Velours et encadrée par des professionnels de l'activité physique adaptée. Personnes en situation de handicap et coéquipiers valides partent dans le même groupe, chacun à son rythme. Joëlettes et fauteuils de randonnée sont prévus selon les besoins. Pique-nique offert par Coumé Vai ; départ de Bordeaux en covoiturage ou rendez-vous sur place. Adhésion, inscription et signature du règlement intérieur obligatoires. L'association peut annuler la sortie en cas de mauvaise météo.",
  partenaire: "Événement organisé par un partenaire : APAS de Velours y participe en équipe, avec joëlettes et coéquipiers. L'inscription à l'équipe APAS passe par la préinscription sur ce site ; un dossard peut être à régler auprès de l'organisateur."
};

function ouvrirDetail(id) {
  const s = sorties.find(x => x.id === id);
  if (!s) return;
  const r = restantes(s);
  const ligne = (label, val) => val ? `<div><dt>${label}</dt><dd>${esc(val)}</dd></div>` : "";
  const placesTxt = !s.ouverte ? "Préinscriptions fermées" : r === 0 ? "Complet · liste d'attente possible" : r !== null ? `${r} place${r > 1 ? "s" : ""} restante${r > 1 ? "s" : ""} sur ${s.places_max}` : "Places limitées";
  $("#detail-date").textContent = libelleDate(s) + (s.mois && !s.date_debut ? " · " + fmtMois(s.mois) : "");
  $("#detail-titre").textContent = s.titre;
  $("#detail-body").innerHTML = `
    <div class="tags">
      ${s.type === "partenaire" ? '<span class="tag tag-partenaire">Événement partenaire</span>' : '<span class="tag">Sortie APAS</span>'}
      ${s.activite ? `<span class="tag">${esc(s.activite)}</span>` : ""}
    </div>
    ${s.description ? `<p class="detail-desc">${esc(s.description)}</p>` : ""}
    <dl class="detail-infos">
      ${ligne("Lieu", s.lieu)}
      ${ligne("Rendez-vous", s.rendez_vous)}
      ${ligne("Horaires", s.horaires)}
      ${ligne("Distance", s.distance)}
      ${ligne("Niveau", s.niveau)}
      ${ligne("Tarif", s.tarif)}
      ${ligne("Places", placesTxt)}
    </dl>
    <p class="detail-type">${TEXTE_TYPE[s.type] || ""}</p>
    ${s.lien && /^https?:\/\//i.test(s.lien) ? `<p><a href="${esc(s.lien)}" target="_blank" rel="noopener">Site de l'événement ↗</a></p>` : ""}
    <p class="hint">Les détails pratiques (rendez-vous, covoiturage, matériel) sont confirmés par l'association avec votre place. Une question ? <a href="mailto:${esc(CFG.contact?.email)}">${esc(CFG.contact?.email)}</a></p>`;
  const q = [s.lieu || s.titre, s.lieu ? "" : "France"].filter(Boolean).join(" ");
  $("#detail-carte").href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q);
  const btn = $("#detail-choisir");
  btn.hidden = !s.ouverte;
  btn.textContent = selection.has(s.id) ? "Sortie déjà choisie · me préinscrire" : "Choisir cette sortie";
  btn.onclick = () => {
    selection.add(s.id);
    $("#dlg-detail").close();
    rendreProgramme(); majBarre(); ouvrirFormulaire();
  };
  $("#dlg-detail").showModal();
}

function majBarre() {
  const n = selection.size;
  $("#selection-bar").hidden = n === 0;
  $("#selection-count").textContent = `${n} sortie${n > 1 ? "s" : ""} choisie${n > 1 ? "s" : ""}`;
}

// ---------- formulaire de préinscription ----------
const form = $("#form-inscription");

function ouvrirFormulaire() {
  const choisies = sorties.filter(s => selection.has(s.id)).sort((a, b) => cleTri(a).localeCompare(cleTri(b)));
  $("#recap-sorties").innerHTML = choisies.map(s => `<li><strong>${esc(s.titre)}</strong> – ${esc(libelleDate(s))}${restantes(s) === 0 ? " <em>(liste d'attente)</em>" : ""}</li>`).join("");
  $("#form-error").hidden = true;
  $("#dlg-inscription").showModal();
}

function majChampsConditionnels() {
  const role = form.role.value;
  $("#bloc-accompagne").hidden = role !== "accompagne";
  $("#hint-adhesion").hidden = form.adherent.value !== "non";
}

function valider() {
  let ok = true, premier = null;
  $$(".invalid", form).forEach(e => e.classList.remove("invalid"));
  for (const name of ["role", "adherent"]) {
    if (!form[name].value) { ok = false; const fs = form.querySelector(`[name=${name}]`).closest("fieldset"); fs.classList.add("invalid"); premier ??= fs; }
  }
  for (const el of $$("input,select,textarea", form)) {
    if (el.type === "radio") continue;
    if (!el.checkValidity()) { ok = false; el.classList.add("invalid"); premier ??= el; }
  }
  if (!ok) {
    const err = $("#form-error");
    err.textContent = form.rgpd.checked ? "Merci de compléter les champs en rouge." : "Merci de compléter les champs en rouge et d'accepter la conservation de vos informations.";
    err.hidden = false;
    premier?.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  return ok;
}

async function envoyer(e) {
  e.preventDefault();
  if (!valider()) return;
  const f = Object.fromEntries(new FormData(form));
  const base = {
    role: f.role, prenom: f.prenom.trim(), nom: f.nom.trim(), email: f.email.trim(), telephone: f.telephone.trim(),
    materiel: f.role === "accompagne" ? (f.materiel || null) : null,
    besoins: f.besoins?.trim() || null, urgence_nom: f.urgence_nom.trim(), urgence_tel: f.urgence_tel.trim(),
    adherent: f.adherent === "oui", message: f.message?.trim() || null,
    mineur: !!f.mineur, accord_photo: !!f.photo, accord_rgpd: true
  };
  const rows = [...selection].map(id => ({ ...base, sortie_id: id }));
  const btn = $("#btn-envoyer");
  btn.disabled = true; btn.textContent = "Envoi…";
  try {
    await DB.creerInscriptions(rows);
    $("#dlg-inscription").close();
    $("#merci-texte").textContent = `Merci ${base.prenom} ! Votre demande pour ${rows.length} sortie${rows.length > 1 ? "s" : ""} est bien enregistrée.`;
    $("#dlg-merci").showModal();
    selection.clear(); form.reset(); majChampsConditionnels(); majBarre();
    places = await DB.placesPrises(); rendreProgramme();
  } catch (err) {
    console.error(err);
    const c = CFG.contact || {};
    $("#form-error").textContent = `L'envoi n'a pas fonctionné. Réessayez, ou écrivez à ${c.email}.`;
    $("#form-error").hidden = false;
  } finally {
    btn.disabled = false; btn.textContent = "Envoyer ma préinscription";
  }
}

// ---------- espace organisateurs ----------
let inscriptions = [];
let sortieActive = null;

async function majNavAdmin() {
  $("#nav-admin").hidden = MODE_DEMO || !(await DB.estConnecte());
}

async function afficherAdmin() {
  majNavAdmin();
  if (!(await DB.estConnecte())) { $("#admin-login").hidden = false; $("#admin-app").hidden = true; return; }
  $("#admin-login").hidden = true; $("#admin-app").hidden = false;
  $("#btn-logout").hidden = MODE_DEMO;
  try {
    [sorties, inscriptions] = await Promise.all([DB.listSorties(), DB.listInscriptions()]);
  } catch (e) {
    if (e.message === "SESSION") return afficherAdmin();
    alert("Chargement impossible : " + e.message); return;
  }
  rendreListeAdmin(); rendreDetail();
}

function rendreListeAdmin() {
  const tri = [...sorties].sort((a, b) => cleTri(a).localeCompare(cleTri(b)));
  $("#admin-sorties").innerHTML = tri.map(s => {
    const ins = inscriptions.filter(i => i.sortie_id === s.id);
    const nouv = ins.filter(i => i.statut === "en_attente").length;
    return `<li><button data-sortie="${esc(s.id)}" class="${s.id === sortieActive ? "active" : ""}">
      <strong>${esc(s.titre)}</strong>
      <span class="count ${nouv ? "new" : ""}" title="${nouv} à traiter / ${ins.length} au total">${nouv ? nouv + " à traiter" : ins.length}</span>
      <small>${esc(libelleDate(s))}${s.type === "partenaire" ? " · partenaire" : ""}</small>
    </button></li>`;
  }).join("");
}

function rendreDetail() {
  const s = sorties.find(x => x.id === sortieActive);
  const el = $("#admin-detail");
  if (!s) { el.innerHTML = '<p class="muted">Choisissez une sortie à gauche.</p>'; return; }
  const ins = inscriptions.filter(i => i.sortie_id === s.id).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const compte = (st) => ins.filter(i => i.statut === st).length;
  const parRole = (r) => ins.filter(i => i.role === r && i.statut !== "refusee").length;
  el.innerHTML = `
    <div class="detail-head">
      <div>
        <h3>${esc(s.titre)}</h3>
        <span class="muted">${esc(libelleDate(s))}${s.lieu ? " · " + esc(s.lieu) : ""} · ${s.places_max ? s.places_max + " places" : "places non fixées"}${s.ouverte ? "" : " · fermée"}</span>
      </div>
      <button class="btn btn-ghost-dark btn-sm" data-edit="${esc(s.id)}">Modifier la sortie</button>
    </div>
    <div class="kpis">
      ${Object.entries(STATUTS).map(([k, v]) => `<span class="kpi">${v} : <strong>${compte(k)}</strong></span>`).join("")}
    </div>
    <div class="kpis">
      ${Object.entries(ROLES).map(([k, v]) => `<span class="kpi">${v} : <strong>${parRole(k)}</strong></span>`).join("")}
    </div>
    ${ins.length ? `<table>
      <thead><tr><th>Personne</th><th>Contact</th><th>Infos</th><th>Statut</th></tr></thead>
      <tbody>${ins.map(i => `
        <tr class="st-${i.statut}">
          <td><strong>${esc(i.prenom)} ${esc(i.nom)}</strong><small>${ROLES[i.role] || esc(i.role)}${i.mineur ? " · mineur" : ""}</small><small>reçue le ${new Date(i.created_at).toLocaleDateString("fr-FR")}</small></td>
          <td><a href="mailto:${esc(i.email)}">${esc(i.email)}</a><small><a href="tel:${esc(i.telephone)}">${esc(i.telephone)}</a></small><small>Urgence : ${esc(i.urgence_nom)} – ${esc(i.urgence_tel)}</small></td>
          <td>${i.adherent ? "Adhérent·e" : "<strong>Pas encore adhérent·e</strong>"}
            ${i.materiel ? `<small>Matériel : ${esc(i.materiel)}</small>` : ""}
            ${i.accord_photo ? "" : "<small>Pas de photo</small>"}
            ${i.besoins || i.message ? `<details class="more"><summary>Notes</summary>${i.besoins ? `<p>${esc(i.besoins)}</p>` : ""}${i.message ? `<p><em>${esc(i.message)}</em></p>` : ""}</details>` : ""}
          </td>
          <td><select data-statut="${esc(i.id)}" aria-label="Statut de ${esc(i.prenom)}">
            ${Object.entries(STATUTS).map(([k, v]) => `<option value="${k}" ${k === i.statut ? "selected" : ""}>${v}</option>`).join("")}
          </select></td>
        </tr>`).join("")}
      </tbody></table>` : '<p class="muted">Aucune préinscription pour l’instant.</p>'}`;
}

function ouvrirSortie(s) {
  const f = $("#form-sortie");
  f.reset();
  $("#dlg-sortie-titre").textContent = s ? "Modifier la sortie" : "Nouvelle sortie";
  $("#btn-supprimer-sortie").hidden = !s;
  const v = s || { type: "apas", ouverte: true };
  for (const k of ["id", "titre", "date_debut", "date_fin", "mois", "lieu", "type", "activite", "places_max", "description", ...CHAMPS_DETAIL]) f[k].value = v[k] ?? "";
  f.ouverte.checked = v.ouverte !== false;
  $("#dlg-sortie").showModal();
}

async function enregistrerSortie(e) {
  e.preventDefault();
  const f = e.target;
  const s = {
    id: f.id.value || undefined, titre: f.titre.value.trim(),
    date_debut: f.date_debut.value || null, date_fin: f.date_fin.value || null,
    mois: f.date_debut.value ? null : (f.mois.value || null),
    lieu: f.lieu.value.trim() || null, type: f.type.value, activite: f.activite.value.trim() || null,
    places_max: f.places_max.value ? Number(f.places_max.value) : null,
    description: f.description.value.trim() || null, ouverte: f.ouverte.checked
  };
  for (const k of CHAMPS_DETAIL) s[k] = f[k].value.trim() || null;
  if (s.lien && !/^https?:\/\//i.test(s.lien)) { f.lien.classList.add("invalid"); return; }
  if (!s.titre) { f.titre.classList.add("invalid"); return; }
  try { await DB.enregistrerSortie(s); $("#dlg-sortie").close(); await afficherAdmin(); }
  catch (err) { alert("Enregistrement impossible : " + err.message); }
}

function exporterCSV() {
  const titre = Object.fromEntries(sorties.map(s => [s.id, s]));
  const cols = ["sortie", "date", "statut", "role", "prenom", "nom", "email", "telephone", "adherent", "materiel", "besoins", "urgence_nom", "urgence_tel", "mineur", "accord_photo", "message", "recue_le"];
  const lignes = inscriptions.map(i => {
    const s = titre[i.sortie_id] || {};
    return [s.titre, s.date_debut || s.mois, STATUTS[i.statut], ROLES[i.role], i.prenom, i.nom, i.email, i.telephone, i.adherent ? "oui" : "non",
      i.materiel, i.besoins, i.urgence_nom, i.urgence_tel, i.mineur ? "oui" : "non", i.accord_photo ? "oui" : "non", i.message, (i.created_at || "").slice(0, 10)];
  });
  const csv = [cols, ...lignes].map(l => l.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = `inscriptions-apas-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

// ---------- navigation ----------
async function route() {
  const admin = location.hash === "#admin";
  $("#public").hidden = admin; $("#admin").hidden = !admin;
  if (admin) { window.scrollTo(0, 0); await afficherAdmin(); }
  else { sorties = await DB.listSorties(); places = await DB.placesPrises().catch(() => ({})); rendreProgramme(); }
}

// ---------- événements ----------
document.addEventListener("click", async (e) => {
  const t = e.target;
  if (t.closest("[data-close]")) t.closest("dialog").close();
  const chip = t.closest(".chip");
  if (chip) { $$(".chip").forEach(c => c.classList.toggle("active", c === chip)); filtre = chip.dataset.filter; rendreProgramme(); }
  const b = t.closest("[data-sortie]");
  if (b) { sortieActive = b.dataset.sortie; rendreListeAdmin(); rendreDetail(); }
  const det = t.closest("[data-detail]");
  if (det) ouvrirDetail(det.dataset.detail);
  const ed = t.closest("[data-edit]");
  if (ed) ouvrirSortie(sorties.find(s => s.id === ed.dataset.edit));
  if (t.closest('[data-nav="accueil"]')) { e.preventDefault(); history.pushState("", "", location.pathname); route(); window.scrollTo(0, 0); }
});

document.addEventListener("change", async (e) => {
  const t = e.target;
  if (t.dataset.select) {
    t.checked ? selection.add(t.dataset.select) : selection.delete(t.dataset.select);
    const card = t.closest(".card"); card.classList.toggle("selected", t.checked);
    t.parentElement.lastChild.textContent = t.checked ? " Choisie" : " Choisir";
    majBarre();
  }
  if (t.dataset.statut) {
    try { await DB.majStatut(t.dataset.statut, t.value); const i = inscriptions.find(x => x.id === t.dataset.statut); i.statut = t.value; rendreListeAdmin(); rendreDetail(); }
    catch (err) { alert("Mise à jour impossible : " + err.message); afficherAdmin(); }
  }
});

form.addEventListener("change", majChampsConditionnels);
form.addEventListener("input", (e) => e.target.classList.remove("invalid"));
form.addEventListener("submit", envoyer);
$("#btn-continuer").addEventListener("click", ouvrirFormulaire);
$("#btn-export").addEventListener("click", exporterCSV);
$("#btn-nouvelle").addEventListener("click", () => ouvrirSortie(null));
$("#form-sortie").addEventListener("submit", enregistrerSortie);
$("#btn-supprimer-sortie").addEventListener("click", async () => {
  const f = $("#form-sortie");
  if (!confirm(`Supprimer « ${f.titre.value} » et toutes ses préinscriptions ? Cette action est définitive.`)) return;
  try { await DB.supprimerSortie(f.id.value); sortieActive = null; $("#dlg-sortie").close(); await afficherAdmin(); }
  catch (err) { alert("Suppression impossible : " + err.message); }
});
$("#btn-logout").addEventListener("click", async () => { await DB.logout(); afficherAdmin(); });
$("#form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target, err = $("#login-error");
  try { await DB.login(f.email.value, f.password.value); err.hidden = true; f.reset(); afficherAdmin(); }
  catch (x) { err.textContent = x.message; err.hidden = false; }
});
window.addEventListener("hashchange", () => { if (location.hash === "#admin" || !$("#admin").hidden) route(); });

// ---------- démarrage ----------
$("#demo-banner").hidden = !MODE_DEMO;
remplirContacts();
majNavAdmin();
route().catch(err => {
  console.error(err);
  $("#liste-sorties").innerHTML = '<p class="empty">Le programme n’a pas pu être chargé. Réessayez dans un instant.</p>';
});
})();
