'use strict';
// Parkapp – Oberfläche (ohne Framework)

const $app = document.getElementById('app');
const state = { me: null, editRanger: null, specFilter: '', specSearch: '', specPlace: null, rangerArea: '', dayUser: '', choosingZone: false, day: null, timer: null };

const ROLE = { admin: 'Admin', ranger: 'Ranger', specialist: 'Entnahmespezialist' };
const STATUS = { pending: 'Wartet auf Freischaltung', active: 'Aktiv', rejected: 'Abgelehnt', inactive: 'Deaktiviert' };
const NAV = {
  admin: [['gebiete', 'Gebiete'], ['entnahmen', 'Entnahmen'], ['abschuesse', 'Abschüsse'], ['ranger', 'Ranger'], ['spezialisten', 'Entnahmespezialisten'], ['einstellungen', 'Einstellungen'], ['konto', 'Mein Konto']],
  ranger: [['entnahmen', 'Entnahmen'], ['abschuesse', 'Abschüsse'], ['gebiet', 'Mein Gebiet'], ['spezialisten', 'Entnahmespezialisten'], ['konto', 'Mein Konto']],
  specialist: [['entnahme', 'Entnahme'], ['konto', 'Mein Konto']],
};

/* ---------- Helfer ---------- */

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = null;
  try { data = await res.json(); } catch { /* leer */ }
  if (!res.ok) {
    const err = new Error(data?.error || `Fehler ${res.status}`);
    err.status = res.status;
    if (res.status === 401 && state.me) { state.me = null; render(); }
    throw err;
  }
  return data;
}

// Handyansicht & aufklappbare Einträge (Zustand bleibt beim automatischen Aktualisieren erhalten)
const MOBILE_Q = window.matchMedia('(max-width: 760px)');
const isMobile = () => MOBILE_Q.matches;
MOBILE_Q.addEventListener?.('change', () => { if (state.me) render(); });
const openFolds = new Set();
function fold(key, summary, body, { open = false, cls = '' } = {}) {
  const isOpen = openFolds.has(key) || (open && !openFolds.has('!' + key));
  const d = h('details', { class: 'fold ' + cls, open: isOpen },
    h('summary', {}, h('div', { class: 'f-sum' }, summary), h('span', { class: 'f-chev', 'aria-hidden': 'true' }, '›')),
    h('div', { class: 'f-body' }, body));
  d.addEventListener('toggle', () => {
    if (d.open) { openFolds.add(key); openFolds.delete('!' + key); } else { openFolds.delete(key); openFolds.add('!' + key); }
  });
  return d;
}
const factList = (pairs) => h('dl', { class: 'facts' }, pairs.filter(Boolean).filter(([, v]) => v !== null && v !== undefined && v !== '')
  .map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));

const fmtDate = (s) => (s ? s.slice(0, 10).split('-').reverse().join('.') : '–');
const fullName = (u) => `${u.first_name} ${u.last_name}`;
const field = (label, input) => h('label', { class: 'f' }, label, input);
const msgBox = () => h('div', { class: 'msg', role: 'status' });
function showMsg(box, text, ok = false) { box.className = 'msg ' + (ok ? 'ok' : 'err'); box.textContent = text; }

// Formular mit Fehleranzeige und Sperre während des Absendens
function form(attrs, onsubmit, ...kids) {
  const box = msgBox();
  const f = h('form', attrs, box, ...kids);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btns = f.querySelectorAll('button');
    btns.forEach((b) => (b.disabled = true));
    box.textContent = '';
    try { await onsubmit(new FormData(f), box, f); }
    catch (err) { showMsg(box, err.message); box.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    finally { btns.forEach((b) => (b.disabled = false)); }
  });
  return f;
}
const val = (fd, k) => (fd.get(k) || '').toString();

/* Navigation: flacher Verlauf wie in einer App.
   Hauptseiten (Menü-Reiter) ersetzen den Eintrag im Verlauf, Unterseiten (Abschuss, Spezialist) liegen genau eine Stufe darüber.
   „Zurück“ führt also von einer Unterseite zur Liste und von einer Hauptseite direkt aus der App. */
const isSubRoute = (r) => /^(abschuss|spezialist)\//.test(r);
let pendingRoute = null;
function go(route) {
  const url = '#/' + route;
  const depth = history.state?.d || 0;
  if (isSubRoute(route)) {
    if (depth === 1) history.replaceState({ d: 1 }, '', url); else history.pushState({ d: 1 }, '', url);
    return render();
  }
  if (depth === 1) { pendingRoute = url; history.back(); return; } // Unterseite verlassen: Eintrag zurücknehmen statt neuen anlegen
  history.replaceState({ d: 0 }, '', url);
  render();
}
window.addEventListener('popstate', () => {
  if (pendingRoute) { history.replaceState({ d: 0 }, '', pendingRoute); pendingRoute = null; }
  else if (!history.state) history.replaceState({ d: isSubRoute(currentRoute()) ? 1 : 0 }, '', location.href);
  render();
});
// Klicks auf interne Links (#/…) über go() leiten
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#/"]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target) return;
  e.preventDefault();
  go(a.getAttribute('href').slice(2));
});
if (!history.state) history.replaceState({ d: 0 }, '', location.href);
const currentRoute = () => location.hash.replace(/^#\/?/, '') || '';

/* ---------- Grundgerüst ---------- */

function authLayout(...content) {
  return h('div', { class: 'auth' },
    h('aside', {}, h('img', { src: '/logo.png', alt: 'Nationalpark Stilfser Joch' }), h('div', { class: 'name' }, 'Parkapp')),
    h('section', {}, h('div', { class: 'box' }, ...content)));
}

function appLayout(route, content) {
  const me = state.me;
  return h('div', {},
    h('header', { class: 'top' },
      h('img', { src: '/logo-bird.png', alt: '' }),
      h('div', { class: 'brand' }, 'Parkapp', h('small', {}, 'Nationalpark Stilfser Joch')),
      h('div', { class: 'spacer' }),
      h('div', { class: 'who' }, fullName(me), h('span', {}, ROLE[me.role])),
      h('button', { class: 'small', onclick: logout }, 'Abmelden')),
    me.must_change_password ? null : h('nav', { class: 'tabs' },
      NAV[me.role].map(([r, label]) => h('a', { href: '#/' + r, class: r === route ? 'active' : null }, label))),
    h('main', {}, content));
}

async function logout() {
  try { await api('/logout', { method: 'POST', body: {} }); } catch { /* egal */ }
  state.me = null;
  go('');
}

async function render() {
  clearInterval(state.timer);
  state.timer = null;
  const route = currentRoute();
  if (!state.me) {
    if (route === 'registrieren') return mount(await viewRegister());
    if (route === 'einrichten') return mount(viewSetup());
    return mount(await viewLogin());
  }
  if (state.me.must_change_password) return mount(appLayout('', viewPassword(true)));
  const allowed = NAV[state.me.role].map(([r]) => r);
  const killRoute = /^abschuss\/(neu(?:-\d+)?|\d+)$/.exec(route);
  if (killRoute && allowed.includes('abschuesse')) {
    const placeholder = h('p', { class: 'loading' }, 'Lade …');
    mount(appLayout('abschuesse', placeholder));
    try {
      const k = killRoute[1];
      placeholder.replaceWith(await viewKillForm(k.startsWith('neu') ? null : Number(k), k.startsWith('neu-') ? Number(k.slice(4)) : null));
    }
    catch (err) { placeholder.replaceWith(h('div', { class: 'msg err' }, err.message)); }
    return;
  }
  const detail = /^spezialist\/(\d+)$/.exec(route);
  if (detail && allowed.includes('spezialisten')) {
    const placeholder = h('p', { class: 'loading' }, 'Lade …');
    mount(appLayout('spezialisten', placeholder));
    try { placeholder.replaceWith(await viewSpecialistDetail(Number(detail[1]))); }
    catch (err) { placeholder.replaceWith(h('div', { class: 'msg err' }, err.message)); }
    return;
  }
  const r = allowed.includes(route) ? route : allowed[0];
  if (r !== route) { history.replaceState({ d: 0 }, '', '#/' + r); }
  const views = { gebiete: viewStructure, ranger: viewRangers, spezialisten: viewSpecialists, gebiet: viewMyArea, konto: viewAccount, entnahme: viewOuting, entnahmen: viewOutings, abschuesse: viewKills, einstellungen: viewSettings };
  const placeholder = h('p', { class: 'loading' }, 'Lade …');
  mount(appLayout(r, placeholder));
  try { placeholder.replaceWith(await views[r]()); }
  catch (err) { placeholder.replaceWith(h('div', { class: 'msg err' }, err.message)); }
}
function mount(node) { $app.replaceChildren(node); }


/* ---------- Anmeldung / Registrierung / Einrichtung ---------- */

async function viewLogin() {
  let setupNeeded = false;
  try { setupNeeded = (await api('/setup')).needed; } catch { /* ignorieren */ }
  return authLayout(
    h('h1', {}, 'Anmelden'),
    setupNeeded ? h('div', { class: 'msg ok' }, 'Noch kein Admin vorhanden. ', h('a', { href: '#/einrichten' }, 'Jetzt einrichten')) : null,
    form({}, async (fd) => {
      const { user } = await api('/login', { method: 'POST', body: { login: val(fd, 'login'), password: val(fd, 'password') } });
      state.me = user;
      go('');
    },
      field('Benutzername oder E-Mail', h('input', { name: 'login', autocomplete: 'username', required: true, autofocus: true })),
      field('Passwort', h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true })),
      h('button', { type: 'submit' }, 'Anmelden')),
    h('p', { class: 'switch' }, 'Entnahmespezialist und noch kein Konto? ', h('a', { href: '#/registrieren' }, 'Hier registrieren')));
}

async function viewRegister() {
  const { communities } = await api('/public/communities');
  const groups = {};
  for (const c of communities) (groups[`${c.area_name} – ${c.circle_name}`] ??= []).push(c);
  const select = h('select', { name: 'community_id', required: true },
    h('option', { value: '' }, '– bitte wählen –'),
    Object.entries(groups).map(([g, list]) => h('optgroup', { label: g }, list.map((c) => h('option', { value: c.id }, c.name)))));

  const f = form({}, async (fd) => {
    if (val(fd, 'password') !== val(fd, 'password2')) throw new Error('Die Passwörter stimmen nicht überein');
    const res = await api('/register', {
      method: 'POST', body: {
        first_name: val(fd, 'first_name'), last_name: val(fd, 'last_name'), email: val(fd, 'email'),
        phone: val(fd, 'phone'), birth_date: val(fd, 'birth_date'), community_id: Number(val(fd, 'community_id')),
        password: val(fd, 'password'), consent: fd.get('consent') === 'on',
      },
    });
    f.replaceWith(h('div', { class: 'msg ok' },
      'Vielen Dank! Ihre Registrierung ist eingegangen. Ihr Benutzername lautet ', h('b', {}, res.username),
      '. Sobald ein Ranger Ihr Konto freigeschaltet hat, können Sie sich damit (oder mit Ihrer E-Mail-Adresse) anmelden.'));
  },
    h('div', { class: 'row' },
      field('Vorname', h('input', { name: 'first_name', required: true, autocomplete: 'given-name' })),
      field('Nachname', h('input', { name: 'last_name', required: true, autocomplete: 'family-name' }))),
    h('div', { class: 'row' },
      field('E-Mail', h('input', { name: 'email', type: 'email', required: true, autocomplete: 'email' })),
      field('Telefonnummer', h('input', { name: 'phone', type: 'tel', required: true, autocomplete: 'tel', placeholder: '+39 …' }))),
    h('div', { class: 'row' },
      field('Geburtsdatum', h('input', { name: 'birth_date', type: 'date', required: true, autocomplete: 'bday' })),
      field('Entnahmegemeinde', select)),
    h('div', { class: 'row' },
      field('Passwort (mind. 8 Zeichen)', h('input', { name: 'password', type: 'password', minlength: 8, required: true, autocomplete: 'new-password' })),
      field('Passwort wiederholen', h('input', { name: 'password2', type: 'password', minlength: 8, required: true, autocomplete: 'new-password' }))),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'consent', required: true }),
      'Ich bin einverstanden, dass meine Angaben vom Nationalpark Stilfser Joch zur Organisation der Entnahme gespeichert und verarbeitet werden.'),
    h('button', { type: 'submit' }, 'Registrieren'));

  return authLayout(
    h('h1', {}, 'Registrierung Entnahmespezialist'),
    communities.length ? f : h('div', { class: 'msg err' }, 'Es sind noch keine Entnahmegemeinden angelegt. Bitte später erneut versuchen.'),
    h('p', { class: 'switch' }, 'Bereits registriert? ', h('a', { href: '#/' }, 'Zur Anmeldung')));
}

function viewSetup() {
  return authLayout(
    h('h1', {}, 'Ersteinrichtung'),
    h('p', { class: 'lead' }, 'Lege das erste Admin-Konto an. Den Einrichtungs-Code hast du beim Deployment als SETUP_TOKEN festgelegt.'),
    form({}, async (fd, box) => {
      if (val(fd, 'password') !== val(fd, 'password2')) throw new Error('Die Passwörter stimmen nicht überein');
      await api('/setup', {
        method: 'POST', body: {
          token: val(fd, 'token'), username: val(fd, 'username'), first_name: val(fd, 'first_name'),
          last_name: val(fd, 'last_name'), email: val(fd, 'email'), password: val(fd, 'password'),
        },
      });
      showMsg(box, 'Admin angelegt – du kannst dich jetzt anmelden.', true);
      setTimeout(() => go(''), 1200);
    },
      field('Einrichtungs-Code', h('input', { name: 'token', type: 'password', required: true })),
      h('div', { class: 'row' },
        field('Vorname', h('input', { name: 'first_name', required: true })),
        field('Nachname', h('input', { name: 'last_name', required: true }))),
      h('div', { class: 'row' },
        field('Benutzername', h('input', { name: 'username', required: true, autocomplete: 'username' })),
        field('E-Mail (optional)', h('input', { name: 'email', type: 'email' }))),
      h('div', { class: 'row' },
        field('Passwort', h('input', { name: 'password', type: 'password', minlength: 8, required: true, autocomplete: 'new-password' })),
        field('Passwort wiederholen', h('input', { name: 'password2', type: 'password', minlength: 8, required: true, autocomplete: 'new-password' }))),
      h('button', { type: 'submit' }, 'Admin anlegen')),
    h('p', { class: 'switch' }, h('a', { href: '#/' }, 'Zur Anmeldung')));
}

/* ---------- Konto ---------- */

function viewPassword(forced) {
  return h('div', { class: 'card', style: 'max-width:480px' },
    h('h2', {}, forced ? 'Bitte neues Passwort festlegen' : 'Passwort ändern'),
    forced ? h('p', { class: 'lead' }, 'Du meldest dich zum ersten Mal an (oder dein Passwort wurde zurückgesetzt). Bitte vergib jetzt ein eigenes Passwort.') : null,
    form({}, async (fd, box, f) => {
      if (val(fd, 'new') !== val(fd, 'new2')) throw new Error('Die neuen Passwörter stimmen nicht überein');
      await api('/me/password', { method: 'POST', body: { current: val(fd, 'current'), new: val(fd, 'new') } });
      f.reset();
      if (forced) { state.me.must_change_password = false; go(''); }
      else showMsg(box, 'Passwort geändert.', true);
    },
      field(forced ? 'Bisheriges (Start-)Passwort' : 'Aktuelles Passwort', h('input', { name: 'current', type: 'password', required: true, autocomplete: 'current-password' })),
      field('Neues Passwort (mind. 8 Zeichen)', h('input', { name: 'new', type: 'password', minlength: 8, required: true, autocomplete: 'new-password' })),
      field('Neues Passwort wiederholen', h('input', { name: 'new2', type: 'password', minlength: 8, required: true, autocomplete: 'new-password' })),
      h('button', { type: 'submit' }, 'Passwort speichern')));
}

async function viewAccount() {
  const { user } = await api('/me');
  state.me = user;
  const facts = [
    ['Name', fullName(user)],
    ['Rolle', ROLE[user.role]],
    user.username && ['Benutzername', user.username],
    user.email && ['E-Mail', user.email],
    user.birth_date && ['Geburtsdatum', fmtDate(user.birth_date)],
    user.community && ['Entnahmegemeinde', `${user.community.name} (${user.community.circle_name}, ${user.community.area_name})`],
    user.areas && ['Zuständigkeitsbereich', user.areas.map((a) => a.name).join(', ') || '–'],
  ].filter(Boolean);
  return h('div', {},
    h('h1', {}, 'Mein Konto'),
    h('div', { class: 'grid2' },
      h('div', { class: 'card' },
        h('h2', {}, 'Meine Daten'),
        h('dl', { class: 'facts' }, facts.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
        h('hr', { style: 'border:0;border-top:1px solid var(--line);margin:1rem 0' }),
        form({}, async (fd, box) => {
          await api('/me', { method: 'PUT', body: { phone: val(fd, 'phone') } });
          showMsg(box, 'Telefonnummer gespeichert.', true);
        },
          field('Telefonnummer', h('input', { name: 'phone', type: 'tel', value: user.phone || '' })),
          h('button', { type: 'submit', class: 'ghost' }, 'Speichern'))),
      viewPassword(false)),
    user.role !== 'specialist' ? await pushCard() : null);
}

/* ---------- Struktur ---------- */

async function viewStructure() {
  const { areas } = await api('/structure');
  const reload = () => render();
  const rename = async (path, obj, label) => {
    const name = prompt(`${label} umbenennen:`, obj.name);
    if (!name || name.trim() === obj.name) return;
    try { await api(`/${path}/${obj.id}`, { method: 'PUT', body: { name } }); reload(); } catch (e) { alert(e.message); }
  };
  const remove = async (path, obj, label) => {
    if (!confirm(`${label} „${obj.name}“ wirklich löschen?`)) return;
    try { await api(`/${path}/${obj.id}`, { method: 'DELETE' }); reload(); } catch (e) { alert(e.message); }
  };
  const addForm = (placeholder, button, onadd) =>
    form({ class: 'inline' }, async (fd) => { await onadd(val(fd, 'name')); reload(); },
      h('input', { name: 'name', placeholder, required: true }), h('button', { type: 'submit', class: 'small' }, button));

  return h('div', {},
    h('h1', {}, 'Gebiete & Entnahmegemeinden'),
    h('p', { class: 'lead' }, 'Aufbau: Gebiet → Entnahmekreis → Entnahmegemeinde → Zone. Ranger werden einem oder mehreren Gebieten zugeordnet, Entnahmespezialisten wählen bei der Registrierung ihre Entnahmegemeinde.'),
    h('div', { class: 'card' },
      h('h2', {}, 'Neues Gebiet'),
      addForm('z.B. Obervinschgau', 'Gebiet anlegen', (name) => api('/areas', { method: 'POST', body: { name } }))),
    areas.length ? null : h('p', { class: 'empty' }, 'Noch keine Gebiete angelegt.'),
    areas.map((a) => h('div', { class: 'card area' },
      h('div', { class: 'head' },
        h('div', { style: 'flex:1' }, h('div', { class: 'tag' }, 'Gebiet'), h('h2', {}, a.name)),
        h('button', { class: 'small ghost', onclick: () => rename('areas', a, 'Gebiet') }, 'Umbenennen'),
        h('button', { class: 'small danger', onclick: () => remove('areas', a, 'Gebiet') }, 'Löschen')),
      a.circles.length ? null : h('p', { class: 'empty' }, 'Noch keine Entnahmekreise.'),
      a.circles.map((c) => circleBox(c,
        h('div', { class: 'head' },
          h('div', { style: 'flex:1' }, h('div', { class: 'tag' }, 'Entnahmekreis'), h('strong', {}, c.name)),
          h('button', { class: 'small ghost', onclick: () => rename('circles', c, 'Entnahmekreis') }, 'Umbenennen'),
          h('button', { class: 'small danger', onclick: () => remove('circles', c, 'Entnahmekreis') }, 'Löschen')),
        zoneRuleControl(c),
        c.communities.map((cm) => h('div', { class: 'comm' },
          h('div', { class: 'head' },
            h('div', { style: 'flex:1' }, h('div', { class: 'tag' }, 'Entnahmegemeinde'),
              h('strong', {}, cm.name), ' ',
              h('span', { class: 'count', title: 'aktive / wartende Entnahmespezialisten' },
                `${cm.specialists_active} Spezialisten${cm.specialists_pending ? ' · ' + cm.specialists_pending + ' wartend' : ''}`)),
            h('button', { class: 'small ghost', onclick: () => rename('communities', cm, 'Entnahmegemeinde') }, 'Umbenennen'),
            h('button', { class: 'small danger', onclick: () => remove('communities', cm, 'Entnahmegemeinde') }, 'Löschen')),
          h('ul', { class: 'comms' },
            cm.zones.length ? null : h('li', { class: 'none' }, 'noch keine Zonen'),
            cm.zones.map((z) => h('li', {}, h('span', { class: 'tag' }, 'Zone'), z.name,
              h('button', { title: 'Zone umbenennen', onclick: () => rename('zones', z, 'Zone') }, '✎'),
              h('button', { title: 'Zone löschen', onclick: () => remove('zones', z, 'Zone') }, '✕')))),
          addForm(`Neue Zone in ${cm.name}, z.B. Lichtenberg`, 'Zone hinzufügen',
            (name) => api('/zones', { method: 'POST', body: { community_id: cm.id, name } })))),
        addForm('Neue Entnahmegemeinde, z.B. Prad', 'Gemeinde hinzufügen',
          (name) => api('/communities', { method: 'POST', body: { circle_id: c.id, name } })))),
      h('div', { style: 'margin-top:1rem' },
        addForm('Neuer Entnahmekreis, z.B. Prad/Glurns/Taufers', 'Kreis hinzufügen',
          (name) => api('/circles', { method: 'POST', body: { area_id: a.id, name } }))))));
}

function circleBox(c, ...children) {
  if (!isMobile()) return h('div', { class: 'circle' }, ...children);
  const zones = c.communities.reduce((n, cm) => n + cm.zones.length, 0);
  return fold('circle-' + c.id,
    [h('div', { class: 'tag' }, 'Entnahmekreis'), h('strong', {}, c.name),
     h('div', { class: 'f-sub' }, `${c.communities.length} Gemeinden · ${zones} Zonen`)],
    children, { cls: 'plain circle' });
}

async function viewMyArea() {
  const { areas } = await api('/structure');
  const isSpec = state.me.role === 'specialist';
  return h('div', {},
    h('h1', {}, isSpec ? 'Meine Gemeinde' : 'Mein Zuständigkeitsbereich'),
    areas.length ? null : h('p', { class: 'empty' }, 'Dir ist noch kein Gebiet zugeordnet.'),
    areas.map((a) => h('div', { class: 'card area' },
      h('div', { class: 'tag' }, 'Gebiet'), h('h2', {}, a.name),
      a.circles.map((c) => circleBox(c,
        isMobile() ? null : h('div', { class: 'tag' }, 'Entnahmekreis'), isMobile() ? null : h('strong', {}, c.name),
        isSpec ? null : zoneRuleControl(c),
        c.communities.map((cm) => h('div', { class: 'comm' + (isSpec && cm.id === state.me.community?.id ? ' mine' : '') },
          h('strong', {}, cm.name), ' ',
          isSpec ? null : h('span', { class: 'count' }, `${cm.specialists_active} aktiv${cm.specialists_pending ? ' · ' + cm.specialists_pending + ' wartend' : ''}`),
          h('ul', { class: 'comms' }, cm.zones.map((z) => h('li', { style: 'padding-right:.8rem' }, h('span', { class: 'tag' }, 'Zone'), z.name))))))))));
}

const ZONE_RULES = {
  day: ['Zone kann nicht gewechselt werden', 'Entnahmespezialist kann nur eine Zone am Tag wählen.'],
  halfday: ['Zu Mittag wechseln', 'Entnahmespezialist kann am Vormittag eine andere Zone wählen als am Nachmittag.'],
  free: ['Beliebig wechseln', 'Entnahmespezialist kann die Zonen beliebig oft am Tag wechseln.'],
};

function zoneRuleControl(c) {
  const current = c.zone_rule || 'free';
  const choose = async (key) => {
    const [label, desc] = ZONE_RULES[key];
    if (!confirm(`Entnahmekreis „${c.name}“\n\n${label}:\n${desc}\n\nEinstellung übernehmen?`)) {
      render(); // Auswahl zurücksetzen
      return;
    }
    try { await api(`/circles/${c.id}/zone-rule`, { method: 'PUT', body: { zone_rule: key } }); render(); }
    catch (e) { alert(e.message); render(); }
  };
  return h('form', { class: 'rulebox', onsubmit: (e) => e.preventDefault() },
    h('div', { class: 'tag' }, 'Zonenwechsel'),
    h('div', { class: 'rules' }, Object.entries(ZONE_RULES).map(([key, [label, desc]]) => h('label', { title: desc },
      h('input', { type: 'radio', name: 'rule', value: key, checked: current === key, onchange: () => choose(key) }), label))),
    h('small', {}, ZONE_RULES[current][1]));
}

/* ---------- Ranger ---------- */

async function viewRangers() {
  const [{ rangers: allRangers }, { areas }] = await Promise.all([api('/rangers'), api('/structure')]);
  if (state.rangerArea && !areas.some((x) => String(x.id) === state.rangerArea)) state.rangerArea = '';
  const rangers = state.rangerArea ? allRangers.filter((r) => r.area_ids.map(String).includes(state.rangerArea)) : allRangers;
  const areaName = Object.fromEntries(areas.map((a) => [a.id, a.name]));
  const ed = state.editRanger;

  const areaChecks = (selected = []) => areas.length
    ? h('div', { class: 'checks' }, areas.map((a) => h('label', {},
      h('input', { type: 'checkbox', name: 'area', value: a.id, checked: selected.includes(a.id) }), a.name)))
    : h('p', { class: 'empty' }, 'Bitte zuerst unter „Gebiete“ ein Gebiet anlegen.');

  const rangerForm = ed
    ? form({}, async (fd) => {
      await api(`/rangers/${ed.id}`, {
        method: 'PUT', body: {
          first_name: val(fd, 'first_name'), last_name: val(fd, 'last_name'), email: val(fd, 'email'),
          phone: val(fd, 'phone'), status: fd.get('active') === 'on' ? 'active' : 'inactive',
          area_ids: fd.getAll('area').map(Number),
        },
      });
      state.editRanger = null; render();
    },
      h('div', { class: 'row' },
        field('Vorname', h('input', { name: 'first_name', required: true, value: ed.first_name })),
        field('Nachname', h('input', { name: 'last_name', required: true, value: ed.last_name }))),
      h('div', { class: 'row' },
        field('E-Mail (optional)', h('input', { name: 'email', type: 'email', value: ed.email || '' })),
        field('Telefon (optional)', h('input', { name: 'phone', type: 'tel', value: ed.phone || '' }))),
      h('div', { class: 'f', style: 'color:var(--muted);font-size:.88rem' }, 'Zuständigkeitsbereich'),
      areaChecks(ed.area_ids),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'active', checked: ed.status === 'active' }), 'Konto aktiv'),
      h('div', { class: 'actions' },
        h('button', { type: 'submit' }, 'Speichern'),
        h('button', { type: 'button', class: 'ghost', onclick: () => { state.editRanger = null; render(); } }, 'Abbrechen')))
    : form({}, async (fd, box, f) => {
      await api('/rangers', {
        method: 'POST', body: {
          username: val(fd, 'username'), first_name: val(fd, 'first_name'), last_name: val(fd, 'last_name'),
          email: val(fd, 'email'), phone: val(fd, 'phone'), password: val(fd, 'password'),
          area_ids: fd.getAll('area').map(Number),
        },
      });
      render();
    },
      h('div', { class: 'row' },
        field('Vorname', h('input', { name: 'first_name', required: true })),
        field('Nachname', h('input', { name: 'last_name', required: true }))),
      h('div', { class: 'row' },
        field('Benutzername', h('input', { name: 'username', required: true, autocomplete: 'off', placeholder: 'z.B. m.gruber' })),
        field('Startpasswort (mind. 8 Zeichen)', h('input', { name: 'password', required: true, minlength: 8, autocomplete: 'new-password' }))),
      h('div', { class: 'row' },
        field('E-Mail (optional)', h('input', { name: 'email', type: 'email' })),
        field('Telefon (optional)', h('input', { name: 'phone', type: 'tel' }))),
      h('div', { class: 'f', style: 'color:var(--muted);font-size:.88rem' }, 'Zuständigkeitsbereich'),
      areaChecks(),
      h('button', { type: 'submit' }, 'Ranger anlegen'));

  const resetPw = async (r) => {
    const pw = prompt(`Neues Startpasswort für ${fullName(r)} (mind. 8 Zeichen).\nDer Ranger muss es bei der nächsten Anmeldung ändern.`);
    if (!pw) return;
    try { await api(`/rangers/${r.id}/reset-password`, { method: 'POST', body: { password: pw } }); alert('Passwort zurückgesetzt.'); render(); }
    catch (e) { alert(e.message); }
  };

  return h('div', {},
    h('h1', {}, 'Ranger'),
    h('div', { class: 'card' },
      h('h2', {}, ed ? `Ranger bearbeiten: ${fullName(ed)} (${ed.username})` : 'Neuen Ranger anlegen'),
      ed ? null : h('p', { class: 'lead', style: 'margin-top:0' }, 'Der Ranger meldet sich mit Benutzername und Startpasswort an und muss danach ein eigenes Passwort festlegen.'),
      rangerForm),
    areas.length > 1 ? h('div', { class: 'toolbar killfilter' }, h('span', {}, 'Gebiet:'), (() => {
      const el = h('select', { onchange: (e) => { state.rangerArea = e.target.value; render(); } }, h('option', { value: '' }, 'Alle Gebiete'),
        areas.map((x) => h('option', { value: String(x.id) }, `${x.name} (${allRangers.filter((r) => r.area_ids.includes(x.id)).length})`)));
      el.value = state.rangerArea || '';
      return el;
    })(), h('span', { class: 'spacer' }), h('span', { class: 'tag' }, rangers.length === allRangers.length ? `${allRangers.length} Ranger` : `${rangers.length} von ${allRangers.length} angezeigt`)) : null,
    h('div', { class: 'card tablewrap' },
      rangers.length ? (() => {
        const actions = (r) => h('div', { class: 'actions' },
          h('button', { class: 'small ghost', onclick: () => { state.editRanger = r; render(); window.scrollTo(0, 0); } }, 'Bearbeiten'),
          h('button', { class: 'small ghost', onclick: () => resetPw(r) }, 'Passwort zurücksetzen'));
        if (isMobile()) return h('div', { class: 'foldlist' }, rangers.map((r) => fold(`ranger-${r.id}`,
          [h('b', {}, fullName(r)), h('span', { class: 'badge ' + r.status }, STATUS[r.status]),
            h('small', { class: 'f-sub' }, r.area_ids.map((id) => areaName[id]).join(', ') || 'kein Gebiet')],
          [factList([['Benutzername', r.username], ['E-Mail', r.email], ['Telefon', r.phone],
            ['Passwort', r.must_change_password ? 'Startpasswort noch nicht geändert' : null]]), actions(r)])));
        return h('table', {},
          h('thead', {}, h('tr', {}, ['Name', 'Benutzername', 'Zuständigkeit', 'Status', ''].map((t) => h('th', {}, t)))),
          h('tbody', {}, rangers.map((r) => h('tr', {},
            h('td', {}, fullName(r), r.email ? h('small', {}, r.email) : null, r.phone ? h('small', {}, r.phone) : null),
            h('td', {}, r.username),
            h('td', {}, r.area_ids.map((id) => areaName[id]).join(', ') || '–'),
            h('td', {}, h('span', { class: 'badge ' + r.status }, STATUS[r.status]),
              r.must_change_password ? h('small', {}, 'Startpasswort noch nicht geändert') : null),
            h('td', {}, actions(r))))));
      })()
        : h('p', { class: 'empty' }, allRangers.length ? 'Keine Ranger in diesem Gebiet.' : 'Noch keine Ranger angelegt.')));
}

/* ---------- Entnahmespezialisten ---------- */

async function viewSpecialists() {
  const q = state.specFilter ? `?status=${state.specFilter}` : '';
  const [{ specialists: all }, { areas }] = await Promise.all([api('/specialists' + q), api('/structure')]);
  // Ort-Filter: Gebiet → Entnahmekreis → Gemeinde (Ranger bekommen von /structure nur ihre eigenen Gebiete)
  const P = (state.specPlace ??= { area: '', circle: '', community: '' });
  const circles = areas.flatMap((a) => a.circles.map((c) => ({ ...c, area_name: a.name })));
  const comms = circles.flatMap((c) => c.communities.map((cm) => ({ ...cm, area_id: c.area_id, circle_name: c.name })));
  // nicht mehr vorhandene Auswahl (z.B. Gebiet entzogen) verwerfen
  if (P.area && !areas.some((a) => String(a.id) === P.area)) Object.assign(P, { area: '', circle: '', community: '' });
  if (P.circle && !circles.some((c) => String(c.id) === P.circle)) Object.assign(P, { circle: '', community: '' });
  if (P.community && !comms.some((c) => String(c.id) === P.community)) P.community = '';
  const inPlace = all.filter((s) => (!P.area || String(s.area_id) === P.area) && (!P.circle || String(s.circle_id) === P.circle) &&
    (!P.community || String(s.community_id) === P.community));
  const needle = state.specSearch.trim().toLowerCase();
  const specialists = needle ? inPlace.filter((s) => [fullName(s), s.email, s.phone, s.community_name, s.username].join(' ').toLowerCase().includes(needle)) : inPlace;
  const cnt = (key, id) => all.filter((s) => s[key] === id).length;
  const placeSel = (key, label, items, countKey, reset) => {
    const el = h('select', { 'aria-label': label, onchange: (e) => { P[key] = e.target.value; reset.forEach((r) => (P[r] = '')); render(); } },
      h('option', { value: '' }, label), items.map((it) => h('option', { value: String(it.id) }, `${it.label} (${cnt(countKey, it.id)})`)));
    el.value = P[key];
    return el;
  };
  const areaSel = areas.length > 1
    ? placeSel('area', 'Alle Gebiete', areas.map((a) => ({ id: a.id, label: a.name })), 'area_id', ['circle', 'community']) : null;
  const circleSel = placeSel('circle', 'Alle Entnahmekreise',
    circles.filter((c) => !P.area || String(c.area_id) === P.area).map((c) => ({ id: c.id, label: areas.length > 1 && !P.area ? `${c.name} (${c.area_name})` : c.name })),
    'circle_id', ['community']);
  const commSel = placeSel('community', 'Alle Gemeinden',
    comms.filter((c) => (!P.area || String(c.area_id) === P.area) && (!P.circle || String(c.circle_id) === P.circle))
      .sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ id: c.id, label: c.name })),
    'community_id', []);
  const placeActive = [P.area, P.circle, P.community].filter(Boolean).length;
  const resetBtn = placeActive || needle || state.specFilter ? h('button', { type: 'button', class: 'small ghost', onclick: () => {
    state.specPlace = { area: '', circle: '', community: '' }; state.specSearch = ''; state.specFilter = ''; render(); } }, 'Filter zurücksetzen') : null;
  const search = h('input', { type: 'search', placeholder: 'Name, E-Mail, Telefon, Gemeinde …', value: state.specSearch, style: 'min-width:220px',
    oninput: (e) => { state.specSearch = e.target.value; clearTimeout(state.searchT); state.searchT = setTimeout(async () => { await render(); const el = document.querySelector('input[type=search]'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 250); } });
  const setStatus = async (s, status, question) => {
    if (question && !confirm(question)) return;
    try { await api(`/specialists/${s.id}/status`, { method: 'POST', body: { status } }); render(); } catch (e) { alert(e.message); }
  };
  const filter = h('select', { onchange: (e) => { state.specFilter = e.target.value; render(); } },
    [['pending', 'Wartend auf Freischaltung'], ['active', 'Aktiv'], ['rejected', 'Abgelehnt'], ['inactive', 'Deaktiviert'], ['', 'Alle']]
      .map(([v, t]) => h('option', { value: v }, t)));
  filter.value = state.specFilter;

  return h('div', {},
    h('h1', {}, 'Entnahmespezialisten'),
    state.me.role === 'ranger' ? h('p', { class: 'lead' }, 'Angezeigt werden die Entnahmespezialisten in deinem Zuständigkeitsbereich.') : null,
    (() => {
      const info = h('span', { class: 'tag' }, specialists.length === all.length ? `${all.length} Einträge` : `${specialists.length} von ${all.length} angezeigt`);
      if (!isMobile()) return h('div', { class: 'toolbar killfilter' }, search, h('span', {}, 'Status:'), filter, areaSel, circleSel, commSel, resetBtn, h('span', { class: 'spacer' }), info);
      const active = placeActive + (needle ? 1 : 0) + (state.specFilter ? 1 : 0);
      return [fold('specfilter', [h('b', {}, 'Filter'), active ? h('span', { class: 'badge active' }, `${active} aktiv`) : null],
        h('div', { class: 'killfilter mobilefilter' }, h('div', { class: 'wide' }, search), field('Status', filter), areaSel ? field('Gebiet', areaSel) : null,
          field('Entnahmekreis', circleSel), field('Gemeinde', commSel), resetBtn), { cls: 'filterfold', open: !!active }),
        h('div', { class: 'toolbar' }, info)];
    })(),
    h('div', { class: 'card tablewrap' },
      specialists.length ? (() => {
        const actions = (s) => h('div', { class: 'actions' },
          s.status === 'pending' ? [
            h('button', { class: 'small', onclick: () => setStatus(s, 'active') }, 'Freischalten'),
            h('button', { class: 'small danger', onclick: () => setStatus(s, 'rejected', `Registrierung von ${fullName(s)} ablehnen?`) }, 'Ablehnen'),
          ] : null,
          s.status === 'active' ? h('button', { class: 'small danger', onclick: () => setStatus(s, 'inactive', `${fullName(s)} deaktivieren?`) }, 'Deaktivieren') : null,
          ['rejected', 'inactive'].includes(s.status) ? h('button', { class: 'small ghost', onclick: () => setStatus(s, 'active') }, 'Aktivieren') : null,
          s.status === 'active' ? banButtons(s) : null);
        const tel = (p) => h('a', { href: 'tel:' + p.replace(/[^+0-9]/g, '') }, p);
        if (isMobile()) return h('div', { class: 'foldlist' }, specialists.map((s) => fold(`spec-${s.id}`,
          [h('b', {}, fullName(s)), h('span', { class: 'badge ' + s.status }, STATUS[s.status]),
            banState(s) ? h('span', { class: 'badge wrong' }, banState(s).permanent ? 'gesperrt' : `gesperrt ${banState(s).days} T.`) : null,
            h('small', { class: 'f-sub' }, `${s.community_name} · ${s.circle_name}`)],
          [factList([['Telefon', tel(s.phone)], ['E-Mail', h('a', { href: 'mailto:' + s.email }, s.email)], ['Benutzername', s.username],
            ['Geburtsdatum', fmtDate(s.birth_date)], ['Gebiet', s.area_name], ['Registriert', fmtDate(s.created_at)],
            ['Sperre', banState(s) ? banText(banState(s)) : null]]),
          h('p', {}, h('a', { href: `#/spezialist/${s.id}`, class: 'btnlink' }, 'Alle Daten, Entnahmen und Abschüsse →')),
          actions(s)])));
        return h('table', {},
          h('thead', {}, h('tr', {}, ['Name', 'Kontakt', 'Geburtsdatum', 'Entnahmegemeinde', 'Status', ''].map((t) => h('th', {}, t)))),
          h('tbody', {}, specialists.map((s) => h('tr', {},
            h('td', {}, h('a', { href: `#/spezialist/${s.id}`, class: 'namelink' }, fullName(s)), h('small', {}, (s.username ? s.username + ' · ' : '') + 'registriert ' + fmtDate(s.created_at))),
            h('td', {}, h('a', { href: 'mailto:' + s.email }, s.email), h('small', {}, tel(s.phone))),
            h('td', {}, fmtDate(s.birth_date)),
            h('td', {}, s.community_name, h('small', {}, `${s.circle_name} · ${s.area_name}`)),
            h('td', {}, h('span', { class: 'badge ' + s.status }, STATUS[s.status]),
              banState(s) ? h('div', {}, h('span', { class: 'badge wrong' }, banText(banState(s)))) : null),
            h('td', {}, actions(s))))));
      })()
        : h('p', { class: 'empty' }, 'Keine Einträge.')));
}

/* ---------- Dialog ---------- */

function modal(title, body, buttons) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'modal' },
      h('h2', {}, title), body,
      h('div', { class: 'actions' }, buttons.map(([label, value, cls]) =>
        h('button', { type: 'button', class: cls || '', onclick: () => { dlg.close(); dlg.remove(); resolve(value); } }, label))));
    dlg.addEventListener('cancel', () => { dlg.remove(); resolve(null); });
    document.body.append(dlg);
    dlg.showModal();
  });
}

/* ---------- Push (Ranger/Admin) ---------- */

const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function keyBytes(b64) {
  const t = b64.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(t + '='.repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));
}
async function currentSub() {
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}
async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Benachrichtigungen wurden nicht erlaubt. Bitte in den Einstellungen des Handys/Browsers für diese Seite erlauben.');
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await api('/push/key');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  await api('/push/subscribe', { method: 'POST', body: sub.toJSON() });
}
async function disablePush() {
  const sub = await currentSub();
  if (sub) { await api('/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }); await sub.unsubscribe(); }
}

async function pushCard() {
  const box = h('div', { class: 'msg', role: 'status' });
  const card = h('div', { class: 'card pushcard' });
  if (!pushSupported()) {
    card.append(h('b', {}, 'Push-Benachrichtigungen'), ' ', h('span', { class: 'lead' },
      isIos() && !isStandalone() ? 'Am iPhone funktionieren sie nur in der installierten App: Teilen → „Zum Home-Bildschirm“, dann die App von dort öffnen.'
        : 'werden von diesem Browser nicht unterstützt.'));
    return card;
  }
  let sub = null, status = { subscribed: false, devices: 0 };
  try { sub = await currentSub(); if (sub) status = await api('/push/status', { method: 'POST', body: { endpoint: sub.endpoint } }); } catch { /* egal */ }
  const on = sub && status.subscribed && Notification.permission === 'granted';
  const run = async (fn, okMsg) => { try { await fn(); if (okMsg) showMsg(box, okMsg, true); else render(); } catch (e) { showMsg(box, e.message); } };
  card.append(h('div', {},
    h('div', { class: 'toolbar', style: 'margin:0' },
      h('b', {}, 'Push-Benachrichtigungen für Schussmeldungen'),
      h('span', { class: 'badge ' + (on ? 'active' : 'pending') }, on ? 'aktiv auf diesem Gerät' : 'auf diesem Gerät aus'),
      h('span', { class: 'spacer' }),
      on ? [
        h('button', { type: 'button', class: 'small ghost', onclick: () => run(() => api('/push/test', { method: 'POST', body: {} }), 'Testnachricht gesendet – sie sollte gleich erscheinen.') }, 'Test senden'),
        h('button', { type: 'button', class: 'small ghost', onclick: () => run(disablePush) }, 'Ausschalten'),
      ] : h('button', { type: 'button', class: 'small', onclick: () => run(enablePush) }, 'Auf diesem Gerät aktivieren')),
    isIos() && !isStandalone() ? h('small', { class: 'hint warn' }, 'iPhone: Push funktioniert nur in der installierten App (Teilen → „Zum Home-Bildschirm“).') : null,
    box));
  return card;
}

/* ---------- Schuss melden (Entnahmespezialist) ---------- */

function getPosition() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), accuracy: Math.round(p.coords.accuracy) }),
      () => resolve(null), { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  });
}

async function reportShot(box) {
  const ok = await modal('Schuss melden', h('div', {},
    h('p', { class: 'warnbox' }, h('b', {}, 'Wichtig: '), 'Diese Meldung ersetzt ', h('b', {}, 'nicht'), ' den Anruf beim Ranger. Bitte ruf deinen Ranger nach dem Schuss zusätzlich an.'),
    h('p', {}, 'Mit „OK“ werden dein Name und dein aktueller Standort als Push-Nachricht an die zuständigen Ranger gesendet.')),
    [['Abbrechen', false, 'ghost'], ['OK', true]]);
  if (!ok) return;
  showMsg(box, 'Standort wird ermittelt …', true);
  const pos = await getPosition();
  try {
    const r = await api('/shots', { method: 'POST', body: pos || {} });
    state.shotResult = { ...r, hadPos: !!pos, at: Date.now() };
    showShotResult(box);
  } catch (e) { showMsg(box, e.message); }
}

// Ergebnis der letzten Schussmeldung (bleibt 15 Minuten stehen, auch beim automatischen Aktualisieren)
function showShotResult(box) {
  const r = state.shotResult;
  if (!r || Date.now() - r.at > 15 * 60000) return;
  const tel = (p) => h('a', { href: 'tel:' + p.replace(/[^+0-9]/g, ''), class: 'btnlink primary' }, `📞 ${p}`);
  box.className = 'msg ok';
  box.replaceChildren(
    h('div', {}, h('b', {}, `Schuss gemeldet um ${fmtTime(new Date(r.at).toISOString())} Uhr. `),
      r.sent ? `Push an ${r.sent} ${r.sent === 1 ? 'Gerät' : 'Geräte'} der Ranger gesendet.` : 'Kein Ranger hat Push aktiviert – bitte unbedingt anrufen!',
      r.hadPos ? '' : ' (Standort war nicht verfügbar.)'),
    r.rangers.some((x) => x.phone) ? h('div', { class: 'callrow' }, 'Jetzt anrufen: ', r.rangers.filter((x) => x.phone).map((x) => h('span', {}, x.name, ' ', tel(x.phone)))) : null);
}

/* ---------- Entnahme (Entnahmespezialist) ---------- */

const TZ = 'Europe/Rome';
const fmtTime = (iso) => new Date(iso).toLocaleTimeString('de-DE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const fmtDateTime = (iso) => new Date(iso).toLocaleString('de-DE', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
function fmtDuration(fromIso, toIso) {
  const min = Math.max(0, Math.round((new Date(toIso) - new Date(fromIso)) / 60000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}
const sameDay = (a, b) => new Date(a).toLocaleDateString('de-DE', { timeZone: TZ }) === new Date(b).toLocaleDateString('de-DE', { timeZone: TZ });
const sinceLabel = (iso, now) => (sameDay(iso, now) ? fmtTime(iso) : fmtDateTime(iso));

async function viewOuting() {
  const { active, zones, lock, stats, ban, shooting } = await api('/outings/current');
  const shootingOver = shooting && Date.now() >= new Date(shooting.end_at).getTime();
  const shootCard = shooting ? h('div', { class: 'card shootcard' + (shootingOver ? ' over' : '') },
    h('div', { class: 'tag' }, 'Schusszeit heute'),
    h('div', { class: 'shoot-big' }, `${shooting.start} – ${shooting.end} Uhr`),
    h('small', {}, `Sonnenaufgang ${shooting.sunrise} · Sonnenuntergang ${shooting.sunset}`)) : null;
  const box = h('div', { class: 'msg', role: 'status' });
  showShotResult(box);
  const act = async (fn) => {
    try { await fn(); state.choosingZone = false; render(); } catch (e) { showMsg(box, e.message); }
  };
  const now = new Date().toISOString();
  let body;
  if (active) {
    body = h('div', { class: 'card outing active' },
      h('div', { class: 'tag' }, 'Entnahme läuft'),
      h('div', { class: 'zone-big' }, active.zone_name),
      h('p', { class: 'lead' }, `seit ${sinceLabel(active.started_at, now)} Uhr · ${fmtDuration(active.started_at, now)}`),
      shooting ? h('p', { class: 'autoend' }, `Wird um ${shooting.end} Uhr (Ende der Schusszeit) automatisch beendet.`) : null,
      h('button', { class: 'bigbtn shotbtn', onclick: () => reportShot(box) }, '🎯 Schuss melden'),
      h('button', { class: 'bigbtn danger', onclick: () => confirm('Entnahme jetzt beenden?') && act(() => api('/outings/end', { method: 'POST', body: {} })) }, 'Entnahme beenden'));
    state.timer = setInterval(render, 60000);
  } else if (ban) {
    body = h('div', { class: 'card outing banned' },
      h('div', { class: 'ban-title' }, ban.permanent ? 'Du bist gesperrt' : `Gesperrt noch für ${ban.days} ${ban.days === 1 ? 'Tag' : 'Tage'}`),
      h('p', {}, ban.permanent ? 'Du kannst derzeit keine Entnahme starten. Bitte wende dich an deinen Ranger.'
        : `Du kannst ab ${ymdDe(ban.free_from)} wieder eine Entnahme starten.`));
  } else if (shootingOver) {
    body = h('div', { class: 'card outing over' },
      h('div', { class: 'ban-title', style: 'color:var(--ink)' }, 'Schusszeit vorbei'),
      h('p', {}, `Die Schusszeit ist heute um ${shooting.end} Uhr zu Ende gegangen. Ab 0:00 Uhr kannst du wieder eine Entnahme starten.`));
  } else if (state.choosingZone) {
    body = h('div', { class: 'card outing' },
      h('h2', {}, 'In welcher Zone bist du unterwegs?'),
      zones.length
        ? h('div', {},
          lock.zoneId ? h('p', { class: 'msg ok' }, `Du kannst ${lock.period} nur in der Zone „${lock.zoneName}“ unterwegs sein.`)
            : lock.rule !== 'free' ? h('p', { class: 'lead' }, lock.rule === 'day' ? 'Hinweis: Die gewählte Zone gilt für den ganzen Tag.' : 'Hinweis: Die gewählte Zone gilt bis Mittag bzw. für den ganzen Nachmittag.') : null,
          h('div', { class: 'zonebtns' }, zones.map((z) => h('button', { class: 'bigbtn', disabled: !z.allowed, onclick: () => act(() => api('/outings/start', { method: 'POST', body: { zone_id: z.id } })) }, z.name))))
        : h('p', { class: 'empty' }, 'Für deine Entnahmegemeinde sind noch keine Zonen angelegt. Bitte wende dich an deinen Ranger.'),
      h('button', { class: 'ghost', style: 'margin-top:.8rem', onclick: () => { state.choosingZone = false; render(); } }, 'Abbrechen'));
  } else {
    body = h('div', { class: 'card outing' },
      h('button', { class: 'bigbtn', onclick: () => { state.choosingZone = true; render(); } }, 'Entnahme starten'));
  }
  if (!active && !state.choosingZone) state.timer = setInterval(render, 60000);
  await killConfig();
  const { kills } = await api('/kills/mine');
  const myKills = h('div', { class: 'card' },
    fold('my-kills', h('h2', { style: 'margin:0' }, `Meine Abschüsse (${kills.length})`),
      killCards(kills, { showShooter: false, showPrice: false }), { cls: 'plain section', open: !isMobile() }));
  const myStats = h('div', { class: 'card' },
    fold('my-stats', [h('h2', { style: 'margin:0' }, 'Meine Entnahmen'), h('small', { class: 'f-sub' }, `${stats.count} Teilnahmen · ${mins(stats.minutes)}`)],
      statsBody(stats), { cls: 'plain section', open: !isMobile() }));
  return h('div', { class: 'outing-wrap' }, h('h1', {}, `Hallo ${state.me.first_name}`), box, body, shootCard, myKills, myStats);
}

const mins = (m) => fmtDuration(0, m * 60000);
function statsCard(stats, title) {
  return h('div', { class: 'card' }, h('h2', {}, title), statsBody(stats));
}
function statsBody(stats) {
  return h('div', {},
    h('div', { class: 'stats' },
      h('div', {}, h('b', {}, String(stats.count)), h('span', {}, stats.count === 1 ? 'Teilnahme' : 'Teilnahmen')),
      h('div', {}, h('b', {}, mins(stats.minutes)), h('span', {}, 'unterwegs gesamt'))),
    stats.zones.length ? h('table', { class: 'statstable' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Zone'), h('th', {}, 'Anzahl'), h('th', {}, 'Zeit'))),
      h('tbody', {}, stats.zones.map((z) => h('tr', {},
        h('td', {}, z.zone_name, h('small', {}, z.community_name)),
        h('td', {}, String(z.count)),
        h('td', {}, mins(z.minutes))))))
      : h('p', { class: 'empty' }, 'Noch keine Entnahmen.'));
}

/* ---------- Detail Entnahmespezialist (Ranger / Admin) ---------- */

async function viewSpecialistDetail(id) {
  await killConfig();
  const { specialist: s, stats, outings, kills, now } = await api(`/specialists/${id}`);
  const facts = [
    ['E-Mail', h('a', { href: 'mailto:' + s.email }, s.email)],
    ['Telefon', h('a', { href: 'tel:' + (s.phone || '').replace(/[^+0-9]/g, '') }, s.phone || '–')],
    ['Geburtsdatum', fmtDate(s.birth_date)],
    ['Entnahmegemeinde', `${s.community_name} (${s.circle_name}, ${s.area_name})`],
    s.username && ['Benutzername', s.username],
    ['Registriert', fmtDate(s.created_at)],
    ['Status', h('span', { class: 'badge ' + s.status }, STATUS[s.status])],
    ['Sperre', banState(s) ? h('span', { class: 'badge wrong' }, banText(banState(s))) : 'keine'],
  ].filter(Boolean);
  return h('div', {},
    h('p', {}, h('a', { href: '#/spezialisten' }, '← Alle Entnahmespezialisten')),
    h('h1', {}, fullName(s)),
    h('div', { class: 'grid2' },
      h('div', { class: 'card' }, h('h2', {}, 'Persönliche Daten'),
        h('dl', { class: 'facts' }, facts.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
        s.status === 'active' ? h('div', { class: 'actions', style: 'margin-top:1rem' }, banButtons(s)) : null),
      statsCard(stats, 'Entnahmen gesamt')),
    h('div', { class: 'card tablewrap' }, fold(`det-kills-${id}`, h('h2', { style: 'margin:0' }, `Abschüsse (${kills.length})`),
      killTable(kills, { showShooter: false, editable: true }), { cls: 'plain section', open: !isMobile() })),
    h('div', { class: 'card tablewrap' }, fold(`det-outings-${id}`, h('h2', { style: 'margin:0' }, `Alle Entnahmen (${outings.length})`),
      !outings.length ? h('p', { class: 'empty' }, 'Noch keine Entnahmen.')
        : isMobile() ? outingList(outings, now, { showName: false })
        : h('table', {},
          h('thead', {}, h('tr', {}, ['Datum', 'Zone', 'Beginn', 'Ende', 'Dauer'].map((t) => h('th', {}, t)))),
          h('tbody', {}, outings.map((o) => h('tr', {},
            h('td', {}, new Date(o.started_at).toLocaleDateString('de-DE', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })),
            h('td', {}, o.zone_name, h('small', {}, o.community_name)),
            h('td', {}, fmtTime(o.started_at)),
            h('td', {}, o.ended_at ? [sinceLabel(o.ended_at, o.started_at), o.auto_ended ? h('small', { class: 'warn' }, 'automatisch beendet') : null] : h('span', { class: 'badge active' }, 'unterwegs')),
            h('td', {}, fmtDuration(o.started_at, o.ended_at || now)))))), { cls: 'plain section', open: !isMobile() })));
}

// Kompakte Liste der Ausgänge für das Handy
function outingList(outings, now, { showName = true, dayRef = null } = {}) {
  return h('ul', { class: 'outlist' }, outings.map((o) => h('li', {},
    h('div', { class: 'f-line' },
      showName ? h('a', { href: `#/spezialist/${o.user_id}`, class: 'namelink' }, `${o.first_name} ${o.last_name}`)
        : h('b', {}, new Date(o.started_at).toLocaleDateString('de-DE', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit' })),
      h('span', { class: 'spacer' }), h('b', {}, fmtDuration(o.started_at, o.ended_at || now))),
    h('small', { class: 'f-sub' }, `${o.zone_name} (${o.community_name}) · ${sinceLabel(o.started_at, dayRef || o.started_at)}–`,
      o.ended_at ? sinceLabel(o.ended_at, dayRef || o.started_at) : h('span', { class: 'badge active' }, 'unterwegs'),
      o.auto_ended ? h('span', { class: 'warn' }, ' · automatisch beendet') : null))));
}

/* ---------- Entnahmen (Ranger / Admin) ---------- */

function localDayRange(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const from = new Date(y, m - 1, d);
  const to = new Date(y, m - 1, d + 1);
  return { from: from.toISOString(), to: to.toISOString() };
}
const todayStr = () => new Date().toLocaleDateString('sv-SE');

async function viewOutings() {
  state.day ??= todayStr();
  const { from, to } = localDayRange(state.day);
  let [{ outings: active, now, windows }, { outings: day }, { shots }] = await Promise.all([
    api('/outings/active'),
    api(`/outings?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
    api(`/shots?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
  ]);
  state.timer = setInterval(render, 60000);
  const shotsCard = h('div', { class: 'card' },
    h('h2', {}, `Schussmeldungen ${state.day === todayStr() ? 'heute' : 'am ' + ymdDe(state.day)} (${shots.length})`),
    shots.length ? h('ul', { class: 'shotlist' }, shots.map((x) => h('li', {},
      h('b', {}, fmtTime(x.created_at)), ' ',
      h('a', { href: `#/spezialist/${x.user_id}`, class: 'namelink' }, `${x.first_name} ${x.last_name}`),
      ` · ${x.zone_name || '–'}${x.community_name ? ' (' + x.community_name + ')' : ''} `,
      x.lat != null ? h('a', { href: `https://www.google.com/maps?q=${x.lat},${x.lng}`, target: '_blank', rel: 'noopener', class: 'btnlink' }, `📍 Karte${x.accuracy ? ' ±' + x.accuracy + ' m' : ''}`) : h('small', { class: 'warn' }, 'ohne Standort'),
      x.phone ? [' ', h('a', { href: 'tel:' + x.phone.replace(/[^+0-9]/g, ''), class: 'btnlink' }, '📞 anrufen')] : null,
      x.kill_id ? h('a', { href: `#/abschuss/${x.kill_id}`, class: 'btnlink' }, '✓ Abschuss eingetragen')
        : [h('a', { href: `#/abschuss/neu-${x.id}`, class: 'btnlink primary' }, '+ Abschuss eintragen'), ' ',
          h('button', { type: 'button', class: 'small danger', onclick: async () => {
            if (!confirm(`Schussmeldung von ${x.first_name} ${x.last_name} um ${fmtTime(x.created_at)} Uhr entfernen?\nDas kann nicht rückgängig gemacht werden.`)) return;
            try { await api(`/shots/${x.id}`, { method: 'DELETE' }); render(); } catch (e) { alert(e.message); }
          } }, 'Entfernen')],
      h('small', {}, x.notified ? `Push an ${x.notified} ${x.notified === 1 ? 'Gerät' : 'Geräte'} zugestellt` : 'kein Push zugestellt'))))
      : h('p', { class: 'empty' }, 'Keine Schussmeldungen.'));

  const byZone = {};
  for (const o of active) (byZone[`${o.zone_name}|${o.community_name}`] ??= []).push(o);
  const tel = (p) => (p ? h('a', { href: 'tel:' + p.replace(/[^+0-9]/g, '') }, p) : '–');

  const dateInput = h('input', { type: 'date', value: state.day, max: todayStr(), onchange: (e) => { state.day = e.target.value || todayStr(); render(); } });
  const people = [...new Map(day.map((o) => [o.user_id, `${o.last_name} ${o.first_name}`])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  if (state.dayUser && !people.some(([uid]) => String(uid) === state.dayUser)) state.dayUser = '';
  const userSelect = h('select', { onchange: (e) => { state.dayUser = e.target.value; render(); } },
    h('option', { value: '' }, 'Alle Personen'), people.map(([uid, n]) => h('option', { value: uid }, n)));
  userSelect.value = state.dayUser;
  day = state.dayUser ? day.filter((o) => String(o.user_id) === state.dayUser) : day;
  const totalMin = day.reduce((s, o) => s + (new Date(o.ended_at || now) - new Date(o.started_at)) / 60000, 0);

  return h('div', {},
    h('div', { class: 'toolbar' }, h('h1', { style: 'margin:0' }, 'Entnahmen'), h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'ghost', onclick: () => { state.exportOutings = !state.exportOutings; render(); } }, state.exportOutings ? 'Export schließen' : 'Excel-Export Ausgänge')),
    state.exportOutings ? exportPanel({ id: 'outings', title: 'Excel-Export Ausgänge', groups: outingExportGroups(), sheet: 'Ausgänge', file: 'Ausgaenge',
      load: async (from, to) => (await api(`/outings?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)).outings }) : null,
    h('div', { class: 'card' },
      h('div', { class: 'toolbar' }, h('h2', { style: 'margin:0' }, 'Jetzt unterwegs'), h('span', { class: 'spacer' }),
        h('span', { class: 'badge ' + (active.length ? 'active' : 'inactive') }, `${active.length} ${active.length === 1 ? 'Person' : 'Personen'}`),
        h('span', { class: 'tag' }, `Stand ${fmtTime(now)}`)),
      windows?.length ? h('p', { class: 'shootline' }, 'Schusszeit heute: ', windows.map((w, i) => [i ? ' · ' : '',
        h('b', {}, `${w.area} ${w.start}–${w.end}`)])) : null,
      active.length ? h('div', { class: 'zonegrid' }, Object.entries(byZone).map(([key, list]) => {
        const [zone, comm] = key.split('|');
        return h('div', { class: 'zonecard' },
          h('div', { class: 'tag' }, comm), h('strong', {}, zone),
          h('ul', {}, list.map((o) => h('li', {},
            h('a', { href: `#/spezialist/${o.user_id}`, class: 'namelink' }, `${o.first_name} ${o.last_name}`),
            h('small', {}, `seit ${sinceLabel(o.started_at, now)} · ${fmtDuration(o.started_at, now)} · `, tel(o.phone))))));
      })) : h('p', { class: 'empty' }, 'Derzeit ist niemand bei der Entnahme.')),
    shotsCard,
    h('div', { class: 'card tablewrap' },
      h('div', { class: 'toolbar' }, h('h2', { style: 'margin:0' }, 'Tagesübersicht'), dateInput, userSelect, h('span', { class: 'spacer' }),
        h('span', { class: 'tag' }, `${day.length} Entnahmen · ${fmtDuration(0, totalMin * 60000)} gesamt`)),
      day.length ? isMobile() ? outingList(day, now, { dayRef: from }) : h('table', {},
        h('thead', {}, h('tr', {}, ['Name', 'Zone', 'Beginn', 'Ende', 'Dauer'].map((t) => h('th', {}, t)))),
        h('tbody', {}, day.map((o) => h('tr', {},
          h('td', {}, h('a', { href: `#/spezialist/${o.user_id}`, class: 'namelink' }, `${o.first_name} ${o.last_name}`), h('small', {}, tel(o.phone))),
          h('td', {}, o.zone_name, h('small', {}, `${o.community_name} · ${o.circle_name}`)),
          h('td', {}, sinceLabel(o.started_at, from)),
          h('td', {}, o.ended_at ? [sinceLabel(o.ended_at, from), o.auto_ended ? h('small', { class: 'warn' }, 'automatisch beendet') : null] : h('span', { class: 'badge active' }, 'unterwegs')),
          h('td', {}, fmtDuration(o.started_at, o.ended_at || now))))))
        : h('p', { class: 'empty' }, 'An diesem Tag gab es keine Entnahmen.')));
}

/* ---------- Sperre ---------- */

const romeDay = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: TZ }); // YYYY-MM-DD
const ymdNum = (ymd) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 864e5;
const ymdDe = (ymd) => ymd.split('-').reverse().join('.');
function banState(s) {
  if (s.banned) return { permanent: true };
  if (s.banned_until && new Date(s.banned_until) > new Date()) {
    const free = romeDay(s.banned_until);
    return { permanent: false, until: s.banned_until, free_from: free, days: ymdNum(free) - ymdNum(romeDay(new Date())) };
  }
  return null;
}
const banText = (b) => b.permanent ? 'Gesperrt' : `Gesperrt noch ${b.days} ${b.days === 1 ? 'Tag' : 'Tage'} – wieder ab ${ymdDe(b.free_from)}`;
function banButtons(s) {
  const set = async (body, question) => {
    if (question && !confirm(question)) return;
    try { await api(`/specialists/${s.id}/ban`, { method: 'POST', body }); render(); } catch (e) { alert(e.message); }
  };
  const b = banState(s);
  return [
    h('button', { class: 'small danger', onclick: () => set({ mode: 'permanent' }, `${fullName(s)} sperren?\n\nEr/sie kann dann keine Entnahme mehr starten, bis die Sperre aufgehoben wird.`) }, 'Gesperrt'),
    h('button', { class: 'small danger', onclick: () => {
      const d = prompt(`${fullName(s)} für wie viele Tage sperren?\n(Der heutige Tag zählt als erster Sperrtag.)`, '15');
      if (d === null) return;
      const n = parseInt(d, 10);
      if (!(n >= 1)) return alert('Bitte eine Zahl ab 1 eingeben.');
      set({ mode: 'days', days: n });
    } }, 'Gesperrt für … Tage'),
    b ? h('button', { class: 'small ghost', onclick: () => set({ mode: 'none' }, `Sperre für ${fullName(s)} aufheben?`) }, 'Sperre aufheben') : null,
  ];
}

/* ---------- Einstellungen (Admin) ---------- */

async function viewSettings() {
  const { prices } = await api('/settings/prices');
  const num = (v) => (v == null ? '' : String(v).replace('.', ','));
  return h('div', {},
    h('h1', {}, 'Einstellungen'),
    h('div', { class: 'card', style: 'max-width:560px' },
      h('h2', {}, 'Preise für Abschüsse'),
      h('p', { class: 'lead', style: 'margin-top:0' }, 'Der Preis wird beim Eintragen eines Abschusses aus dem Gewicht (aufgebrochen) berechnet. Bereits gespeicherte Abschüsse behalten ihren Preis, bis sie bearbeitet werden.'),
      form({}, async (fd, box) => {
        await api('/settings/prices', { method: 'PUT', body: { tier: val(fd, 'tier'), other: val(fd, 'other'), wrong: val(fd, 'wrong'), vat: val(fd, 'vat') } });
        KILL_CFG = null;
        showMsg(box, 'Preise gespeichert.', true);
      },
        field('Tier – Preis je kg (€)', h('input', { name: 'tier', inputmode: 'decimal', value: num(prices.tier), placeholder: 'z.B. 4,50' })),
        field('Kalb, Schmaltier, Spießer (J-Hirsch), T-Hirsch – Preis je kg (€)', h('input', { name: 'other', inputmode: 'decimal', value: num(prices.other) })),
        field('Fehlabschuss – erhöhter Preis je kg (€)', h('input', { name: 'wrong', inputmode: 'decimal', value: num(prices.wrong) })),
        field('Mehrwertsteuersatz (%)', h('input', { name: 'vat', inputmode: 'decimal', value: num(prices.vat), placeholder: 'z.B. 10' })),
        h('button', { type: 'submit' }, 'Speichern'))),
    await shootingCard(),
    await bioEditorCard());
}

async function shootingCard() {
  const cfg = await api('/settings/shooting');
  const box = h('div', { class: 'msg', role: 'status' });
  const sb = h('input', { type: 'number', min: 0, max: 240, value: cfg.start_before, style: 'width:6rem' });
  const eo = h('input', { type: 'number', min: 0, max: 240, value: Math.abs(cfg.end_offset), style: 'width:6rem' });
  const dir = h('select', {}, h('option', { value: '-1' }, 'vor'), h('option', { value: '1' }, 'nach'));
  dir.value = cfg.end_offset < 0 ? '-1' : '1';
  const offs = cfg.areas.map((a) => ({ a, input: h('input', { type: 'number', min: -60, max: 60, value: a.sun_offset, style: 'width:5rem' }) }));
  return h('div', { class: 'card' },
    h('h2', {}, 'Schusszeit'),
    h('p', { class: 'lead', style: 'margin-top:0' }, 'Grundlage sind Sonnenauf- und -untergang für Bozen aus dem Sonne-Mond-Kalender 2026 der Südtiroler Jägerzeitung (01.04.2026–31.01.2027; danach berechnet). Entnahmen, die bis zum Ende der Schusszeit nicht beendet wurden, beendet die App automatisch; danach ist ein neuer Start erst ab 0:00 Uhr des nächsten Tages möglich.'),
    h('div', { class: 'shootform' },
      h('label', {}, 'Beginn: ', sb, ' Minuten vor Sonnenaufgang'),
      h('label', {}, 'Ende: ', eo, ' Minuten ', dir, ' Sonnenuntergang')),
    h('table', { class: 'bioedit', style: 'margin-top:.8rem' },
      h('thead', {}, h('tr', {}, ['Gebiet', 'Korrektur zu Bozen (Min.)', 'Heute: Sonnenaufgang / -untergang', 'Schusszeit heute'].map((t) => h('th', {}, t)))),
      h('tbody', {}, offs.map(({ a, input }) => h('tr', {}, h('td', {}, a.name), h('td', {}, input),
        h('td', {}, `${a.today.sunrise} / ${a.today.sunset}`), h('td', {}, h('b', {}, `${a.today.start} – ${a.today.end}`)))))),
    h('small', { class: 'hint' }, 'Korrekturwerte laut Kalender: Reschen +3, Stilfser Joch +4, Schlanders +2, Meran +1, Sterzing ±0, Bruneck −2.'),
    box,
    h('button', { type: 'button', style: 'margin-top:.6rem', onclick: async () => {
      try {
        await api('/settings/shooting', { method: 'PUT', body: {
          start_before: parseInt(sb.value, 10), end_offset: parseInt(eo.value, 10) * Number(dir.value),
          areas: offs.map(({ a, input }) => ({ id: a.id, sun_offset: parseInt(input.value || '0', 10) })),
        } });
        render();
      } catch (e) { showMsg(box, e.message); }
    } }, 'Speichern'));
}

/* ---------- Excel-Export ---------- */

const xlFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
function xlSerial(iso) {
  if (!iso) return null;
  const p = Object.fromEntries(xlFmt.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) / 864e5 + 25569;
}
const xlDate = (iso) => (iso ? Math.floor(xlSerial(iso)) : null);
const xlTime = (iso) => (iso ? xlSerial(iso) % 1 : null);
const yesNo = (b) => (b ? 'ja' : 'nein');

function loadCols(id, all) {
  try {
    const saved = JSON.parse(localStorage.getItem('parkapp.export.' + id) || 'null');
    if (Array.isArray(saved)) return new Set(saved.filter((k) => all.includes(k)));
  } catch { /* Speicher nicht verfügbar */ }
  return new Set(all);
}
function saveCols(id, set) {
  try { localStorage.setItem('parkapp.export.' + id, JSON.stringify([...set])); } catch { /* egal */ }
}

// Export-Bereich mit Zeitraum und Spalten-Häkchen
function exportPanel({ id, title, groups, load, sheet, file }) {
  const all = groups.flatMap((g) => g.cols.map((c) => c.key));
  const chosen = loadCols(id, all);
  state.exportRange ??= {};
  const range = (state.exportRange[id] ??= { from: `${new Date().getFullYear()}-01-01`, to: todayStr() });
  const fromIn = h('input', { type: 'date', value: range.from, onchange: (e) => { range.from = e.target.value; } });
  const toIn = h('input', { type: 'date', value: range.to, onchange: (e) => { range.to = e.target.value; } });
  const box = h('div', { class: 'msg', role: 'status' });
  const boxes = {};
  const sync = () => { saveCols(id, chosen); for (const [k, el] of Object.entries(boxes)) el.checked = chosen.has(k); };
  const btn = h('button', { type: 'button', onclick: async () => {
    box.className = 'msg'; box.textContent = '';
    const cols = groups.flatMap((g) => g.cols).filter((c) => chosen.has(c.key));
    if (!cols.length) return showMsg(box, 'Bitte mindestens eine Spalte auswählen.');
    if (!fromIn.value || !toIn.value || fromIn.value > toIn.value) return showMsg(box, 'Bitte einen gültigen Zeitraum wählen.');
    btn.disabled = true;
    try {
      const from = localDayRange(fromIn.value).from;
      const to = localDayRange(toIn.value).to;
      const items = await load(from, to);
      const blob = window.makeXlsx(sheet, cols.map((c) => ({ label: c.label, type: c.type || 'text' })), items.map((it) => cols.map((c) => c.get(it))));
      const a = h('a', { href: URL.createObjectURL(blob), download: `${file}_${fromIn.value}_bis_${toIn.value}.xlsx` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      showMsg(box, `${items.length} ${items.length === 1 ? 'Zeile' : 'Zeilen'} exportiert.`, true);
    } catch (e) { showMsg(box, e.message); } finally { btn.disabled = false; }
  } }, 'Excel herunterladen');
  return h('div', { class: 'card exportcard' },
    h('h2', {}, title),
    h('div', { class: 'toolbar' }, h('span', {}, 'Von'), fromIn, h('span', {}, 'bis'), toIn, h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'small ghost', onclick: () => { all.forEach((k) => chosen.add(k)); sync(); } }, 'Alle Spalten'),
      h('button', { type: 'button', class: 'small ghost', onclick: () => { chosen.clear(); sync(); } }, 'Keine')),
    h('div', { class: 'colgroups' }, groups.map((g) => h('fieldset', {},
      h('legend', {}, g.label),
      g.cols.map((c) => h('label', {}, (boxes[c.key] = h('input', { type: 'checkbox', checked: chosen.has(c.key),
        onchange: (e) => { e.target.checked ? chosen.add(c.key) : chosen.delete(c.key); saveCols(id, chosen); } })), c.label))))),
    box, btn);
}

function killExportGroups() {
  const bioFields = new Map();
  for (const [, list] of Object.entries(KILL_CFG.biometrics)) for (const [k, label, unit] of list) if (!bioFields.has(k)) bioFields.set(k, [label, unit]);
  return [
    { label: 'Abschuss', cols: [
      { key: 'datum', label: 'Datum', type: 'date', get: (k) => xlDate(k.shot_at) },
      { key: 'uhrzeit', label: 'Uhrzeit', type: 'time', get: (k) => xlTime(k.shot_at) },
      { key: 'stueck', label: 'Stück', get: (k) => classLabel(k.animal_class) },
      { key: 'fehl', label: 'Fehlabschuss', get: (k) => yesNo(k.wrong_kill) },
      { key: 'zone', label: 'Zone', get: (k) => k.zone_name },
      { key: 'gemeinde', label: 'Entnahmegemeinde', get: (k) => k.community_name },
      { key: 'kreis', label: 'Entnahmekreis', get: (k) => k.circle_name },
      { key: 'gebiet', label: 'Gebiet', get: (k) => k.area_name },
    ] },
    { label: 'Schütze', cols: [
      { key: 'schuetze', label: 'Schütze', get: (k) => `${k.shooter_first} ${k.shooter_last}` },
      { key: 'benutzer', label: 'Benutzername', get: (k) => k.shooter_username || '' },
      { key: 'protokoll', label: 'Entnahme-Eintrag vorhanden', get: (k) => yesNo(k.in_outing) },
    ] },
    { label: 'Ort und Schuss', cols: [
      { key: 'ort', label: 'Ort', get: (k) => killPlace(k) },
      { key: 'lat', label: 'Breitengrad', type: 'num', get: (k) => k.lat },
      { key: 'lng', label: 'Längengrad', type: 'num', get: (k) => k.lng },
      { key: 'schuesse', label: 'Abgegebene Schüsse', type: 'num', get: (k) => k.shots },
      { key: 'distanz', label: 'Distanz (m)', type: 'num', get: (k) => k.distance_m },
    ] },
    { label: 'Begleitung', cols: [
      ...KILL_CFG.companions.map(([c, label]) => ({ key: 'beg_' + c, label: 'Begleitung ' + label, type: 'num', get: (k) => k.companions[c] || 0 })),
      { key: 'beg_sum', label: 'Begleitung gesamt', type: 'num', get: (k) => Object.values(k.companions).reduce((a, b) => a + b, 0) },
    ] },
    { label: 'Körpermaße', cols: [...bioFields].map(([key, [label, unit]]) => ({
      key: 'bio_' + key, label: unit && unit !== 'bool' ? `${label} (${unit})` : label, type: unit === 'bool' ? 'text' : 'num',
      get: (k) => { const v = k.biometrics[key]; return v === undefined ? null : unit === 'bool' ? yesNo(v) : v; },
    })) },
    { label: 'Preis', cols: [
      { key: 'preis_kg', label: 'Preis je kg (€)', type: 'money', get: (k) => k.price_per_kg },
      { key: 'mwst', label: 'MwSt (%)', type: 'num', get: (k) => k.vat_percent },
      { key: 'netto', label: 'Netto (€)', type: 'money', get: (k) => k.price_net },
      { key: 'mwst_betrag', label: 'MwSt-Betrag (€)', type: 'money', get: (k) => (k.price_gross != null ? Math.round((k.price_gross - k.price_net) * 100) / 100 : null) },
      { key: 'brutto', label: 'Gesamt (€)', type: 'money', get: (k) => k.price_gross },
    ] },
    { label: 'Erfassung', cols: [
      { key: 'erfasst', label: 'Eingetragen von', get: (k) => `${k.recorder_first} ${k.recorder_last}` },
    ] },
  ];
}

function outingExportGroups() {
  const durMin = (o) => Math.round(((o.ended_at ? new Date(o.ended_at) : new Date()) - new Date(o.started_at)) / 60000);
  return [
    { label: 'Ausgang', cols: [
      { key: 'datum', label: 'Datum', type: 'date', get: (o) => xlDate(o.started_at) },
      { key: 'beginn', label: 'Beginn', type: 'datetime', get: (o) => xlSerial(o.started_at) },
      { key: 'ende', label: 'Ende', type: 'datetime', get: (o) => xlSerial(o.ended_at) },
      { key: 'dauer_min', label: 'Dauer (Minuten)', type: 'num', get: durMin },
      { key: 'dauer', label: 'Dauer (h:mm)', get: (o) => { const m = durMin(o); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; } },
      { key: 'status', label: 'Status', get: (o) => (!o.ended_at ? 'unterwegs' : o.auto_ended ? 'automatisch beendet' : 'beendet') },
    ] },
    { label: 'Person', cols: [
      { key: 'vorname', label: 'Vorname', get: (o) => o.first_name },
      { key: 'nachname', label: 'Nachname', get: (o) => o.last_name },
      { key: 'benutzer', label: 'Benutzername', get: (o) => o.username || '' },
      { key: 'telefon', label: 'Telefon', get: (o) => o.phone || '' },
      { key: 'email', label: 'E-Mail', get: (o) => o.email || '' },
    ] },
    { label: 'Ort', cols: [
      { key: 'zone', label: 'Zone', get: (o) => o.zone_name },
      { key: 'gemeinde', label: 'Entnahmegemeinde', get: (o) => o.community_name },
      { key: 'kreis', label: 'Entnahmekreis', get: (o) => o.circle_name },
      { key: 'gebiet', label: 'Gebiet', get: (o) => o.area_name },
    ] },
  ];
}

/* ---------- Körpermaße-Editor (Admin) ---------- */

function bioKey(label, taken) {
  let k = label.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 34);
  if (!k) k = 'feld';
  if (!/^[a-z]/.test(k)) k = 'f_' + k;
  let out = k;
  for (let n = 2; taken.has(out); n++) out = k + '_' + n;
  return out;
}

async function bioEditorCard() {
  const cfg = await api('/kills/config');
  const ed = Object.fromEntries(cfg.classes.map(([c]) => [c, cfg.biometrics[c].map(([key, label, unit, max]) =>
    unit === 'bool' ? { key, label, type: 'bool', unit: '', max: '' } : { key, label, type: 'num', unit, max })]));
  let cls = state.bioCls && ed[state.bioCls] ? state.bioCls : cfg.classes[0][0];
  const wrap = h('div', {});
  const box = h('div', { class: 'msg', role: 'status' });
  const allKeys = () => new Set(Object.values(ed).flat().map((f) => f.key).filter(Boolean));

  function draw() {
    const list = ed[cls];
    const move = (i, d) => { const j = i + d; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; draw(); };
    wrap.replaceChildren(
      h('div', { class: 'classbtns small' }, cfg.classes.map(([c, label]) => h('button', { type: 'button', class: c === cls ? 'sel' : 'ghost',
        onclick: () => { cls = state.bioCls = c; draw(); } }, `${label} (${ed[c].length})`))),
      h('table', { class: 'bioedit' },
        h('thead', {}, h('tr', {}, ['Bezeichnung', 'Art', 'Einheit', 'Max.', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, list.map((f, i) => h('tr', {},
          h('td', {}, h('input', { value: f.label, placeholder: 'z.B. Rosenumfang', oninput: (e) => { f.label = e.target.value; } })),
          h('td', {}, (() => { const sel = h('select', { disabled: f.key === 'gewicht', onchange: (e) => { f.type = e.target.value; draw(); } },
            h('option', { value: 'num' }, 'Zahl'), h('option', { value: 'bool' }, 'Ja / Nein')); sel.value = f.type; return sel; })()),
          h('td', {}, f.type === 'bool' ? '–' : h('input', { value: f.unit, size: 5, placeholder: 'cm', oninput: (e) => { f.unit = e.target.value; } })),
          h('td', {}, f.type === 'bool' ? '–' : h('input', { value: f.max, size: 6, inputmode: 'decimal', oninput: (e) => { f.max = e.target.value; } })),
          h('td', {}, h('div', { class: 'actions' },
            h('button', { type: 'button', class: 'small ghost', disabled: i === 0, title: 'nach oben', onclick: () => move(i, -1) }, '↑'),
            h('button', { type: 'button', class: 'small ghost', disabled: i === list.length - 1, title: 'nach unten', onclick: () => move(i, 1) }, '↓'),
            h('button', { type: 'button', class: 'small danger', disabled: f.key === 'gewicht',
              title: f.key === 'gewicht' ? 'Wird für die Preisberechnung benötigt' : 'Feld entfernen',
              onclick: () => { list.splice(i, 1); draw(); } }, '✕'))))))),
      h('div', { class: 'actions', style: 'margin-top:.6rem' },
        h('button', { type: 'button', class: 'ghost', onclick: () => { list.push({ key: '', label: '', type: 'num', unit: '', max: 1000 }); draw(); } }, '+ Feld hinzufügen'),
        h('span', { class: 'spacer', style: 'flex:1' }),
        h('button', { type: 'button', class: 'small ghost', onclick: async () => {
          if (!confirm('Alle Wildarten auf die ursprünglichen Körpermaße zurücksetzen?')) return;
          try { await api('/settings/biometrics', { method: 'DELETE' }); KILL_CFG = null; render(); } catch (e) { showMsg(box, e.message); }
        } }, 'Standard wiederherstellen'),
        h('button', { type: 'button', onclick: async () => {
          const taken = allKeys();
          for (const l of Object.values(ed)) for (const f of l) {
            if (!f.label.trim()) return showMsg(box, 'Bitte allen Feldern eine Bezeichnung geben (oder leere Felder entfernen).');
            if (!f.key) { f.key = bioKey(f.label, taken); taken.add(f.key); }
          }
          try {
            await api('/settings/biometrics', { method: 'PUT', body: { biometrics: ed } });
            KILL_CFG = null;
            showMsg(box, 'Körpermaße gespeichert.', true);
          } catch (e) { showMsg(box, e.message); }
        } }, 'Speichern')));
  }
  draw();
  return h('div', { class: 'card' },
    h('h2', {}, 'Körpermaße je Wildart'),
    h('p', { class: 'lead', style: 'margin-top:0' }, 'Diese Felder erscheinen beim Eintragen eines Abschusses. „Gewicht“ wird für den Preis gebraucht und kann nur umbenannt werden. Entfernte Felder bleiben bei alten Abschüssen gespeichert, werden aber nicht mehr angezeigt.'),
    box, wrap);
}

/* ---------- Abschüsse ---------- */

let KILL_CFG = null;
async function killConfig() {
  KILL_CFG ??= await api('/kills/config');
  return KILL_CFG;
}
const classLabel = (k) => Object.fromEntries(KILL_CFG.classes)[k] || k;
const toLocalInput = (iso) => {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const companionLabel = (k) => Object.fromEntries(KILL_CFG.companions)[k] || classLabel(k);
const euro = (n) => n == null ? '–' : n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
function companionsText(c) {
  const parts = Object.entries(c || {}).filter(([, n]) => n).map(([k, n]) => `${n}× ${companionLabel(k)}`);
  return parts.length ? parts.join(', ') : '–';
}
function biometricsText(cls, b) {
  const defs = KILL_CFG.biometrics[cls] || [];
  const parts = defs.filter(([k]) => b?.[k] !== undefined && b?.[k] !== '').map(([k, label, unit]) =>
    unit === 'bool' ? `${label}: ${b[k] ? 'ja' : 'nein'}` : `${label} ${String(b[k]).replace('.', ',')}${unit && unit !== 'Stk.' ? ' ' + unit : ''}`);
  return parts.length ? parts.join(' · ') : '–';
}
function counter(value, onChange, min = 0) {
  return h('span', { class: 'counter' },
    h('button', { type: 'button', class: 'small ghost', disabled: value <= min, onclick: () => onChange(value - 1) }, '−'),
    h('b', {}, String(value)),
    h('button', { type: 'button', class: 'small', onclick: () => onChange(value + 1) }, '+'));
}

const KILL_SORT = { Datum: 'date', Stück: 'class', Zone: 'zone', Schütze: 'shooter', Ort: 'place', 'Schüsse / Distanz': 'shots', Preis: 'price' };
function killActions(k) {
  return h('div', { class: 'actions' },
    h('a', { href: `#/abschuss/${k.id}`, class: 'btnlink' }, 'Bearbeiten'),
    h('button', { class: 'small danger', onclick: async () => {
      if (!confirm(`Abschuss „${classLabel(k.animal_class)}“ vom ${fmtDateTime(k.shot_at)} wirklich löschen?${k.shot_report_id ? '\nDie zugehörige Schussmeldung wird ebenfalls entfernt.' : ''}`)) return;
      try { await api(`/kills/${k.id}`, { method: 'DELETE' }); render(); } catch (e) { alert(e.message); }
    } }, 'Löschen'));
}

// Aufklappbare Karten: oben das Wichtigste, aufgeklappt alle Daten zum Stück
function killCards(kills, { showShooter = true, editable = false, showPrice = true } = {}) {
  if (!kills.length) return h('p', { class: 'empty' }, 'Keine Abschüsse.');
  return h('div', { class: 'foldlist' }, kills.map((k) => {
    const bio = (KILL_CFG.biometrics[k.animal_class] || []).filter(([key]) => k.biometrics?.[key] !== undefined && k.biometrics[key] !== '')
      .map(([key, label, unit]) => [label, unit === 'bool' ? (k.biometrics[key] ? 'ja' : 'nein') : `${String(k.biometrics[key]).replace('.', ',')}${unit && unit !== 'Stk.' ? ' ' + unit : ''}`]);
    return fold(`kill-${k.id}`, [
      h('div', { class: 'f-line' }, h('b', {}, classLabel(k.animal_class)),
        k.wrong_kill ? h('span', { class: 'badge wrong' }, 'Fehlabschuss') : null,
        h('span', { class: 'spacer' }), showPrice && k.price_gross != null ? h('b', { class: 'f-price' }, euro(k.price_gross)) : null),
      h('small', { class: 'f-sub' }, `${fmtDateTime(k.shot_at)} · ${k.zone_name} (${k.community_name})${showShooter ? ' · ' + k.shooter_first + ' ' + k.shooter_last : ''}`),
    ], [
      factList([
        showShooter && ['Schütze', [h('a', { href: `#/spezialist/${k.shooter_id}`, class: 'namelink' }, `${k.shooter_first} ${k.shooter_last}`),
          k.in_outing ? null : h('small', { class: 'warn' }, ' ohne Entnahme-Eintrag')]],
        ['Ort', [killPlace(k), k.loc_from_shot && k.location ? h('small', {}, ' (Standort vom Schützen)') : null, k.lat != null ? [' ', h('a', { href: `https://www.google.com/maps?q=${k.lat},${k.lng}`, target: '_blank', rel: 'noopener' }, '📍 Karte')] : null]],
        ['Entnahmekreis', k.circle_name],
        ['Schüsse', String(k.shots)], ['Distanz', k.distance_m ? `${k.distance_m} m` : null],
        ['Begleitung', companionsText(k.companions)],
        ...bio,
        showPrice && k.price_gross != null && ['Preis', `${String(k.biometrics.gewicht).replace('.', ',')} kg × ${euro(k.price_per_kg)}${k.vat_percent ? ' + ' + String(k.vat_percent).replace('.', ',') + ' % MwSt' : ''} = ${euro(k.price_gross)}`],
      ]),
      editable ? killActions(k) : null,
    ], { cls: k.wrong_kill ? 'wrongfold' : '' });
  }));
}

const killPlace = (k) => k.location || (k.loc_from_shot ? 'Standort des Schützen' : '–');
function killTable(kills, { showShooter = true, editable = false, sort = null } = {}) {
  if (!kills.length) return h('p', { class: 'empty' }, 'Keine Abschüsse.');
  if (isMobile()) return killCards(kills, { showShooter, editable });
  const th = (t) => {
    const key = KILL_SORT[t];
    if (!sort || !key) return h('th', {}, t);
    const active = sort.key === key;
    return h('th', { class: 'sortable' + (active ? ' active' : ''), title: 'Sortieren', onclick: () => sort.onSort(key) },
      t, h('span', { class: 'arrow' }, active ? (sort.dir > 0 ? ' ▲' : ' ▼') : ' ↕'));
  };
  return h('table', {},
    h('thead', {}, h('tr', {}, ['Datum', 'Stück', 'Zone', showShooter && 'Schütze', 'Ort', 'Schüsse / Distanz', 'Begleitung', 'Körpermaße', 'Preis', editable && '']
      .filter((t) => t !== false).map(th))),
    h('tbody', {}, kills.map((k) => h('tr', { class: k.wrong_kill ? 'wrongrow' : null },
      h('td', {}, new Date(k.shot_at).toLocaleDateString('de-DE', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }), h('small', {}, fmtTime(k.shot_at) + ' Uhr')),
      h('td', {}, h('b', {}, classLabel(k.animal_class)), k.wrong_kill ? h('span', { class: 'badge wrong' }, 'Fehlabschuss') : null,),
      h('td', {}, k.zone_name, h('small', {}, `${k.community_name} · ${k.circle_name}`)),
      showShooter ? h('td', {}, h('a', { href: `#/spezialist/${k.shooter_id}`, class: 'namelink' }, `${k.shooter_first} ${k.shooter_last}`),
        k.in_outing ? null : h('small', { class: 'warn' }, 'ohne Entnahme-Eintrag')) : null,
      h('td', {}, killPlace(k), k.lat != null ? h('small', {}, k.loc_from_shot ? 'vom Schützen · ' : null, h('a', { href: `https://www.openstreetmap.org/?mlat=${k.lat}&mlon=${k.lng}#map=16/${k.lat}/${k.lng}`, target: '_blank', rel: 'noopener' }, 'Karte')) : null),
      h('td', {}, `${k.shots} ${k.shots === 1 ? 'Schuss' : 'Schüsse'}`, h('small', {}, k.distance_m ? `${k.distance_m} m` : '–')),
      h('td', {}, companionsText(k.companions)),
      h('td', { class: 'bio' }, biometricsText(k.animal_class, k.biometrics)),
      h('td', { class: 'price' }, k.price_gross != null ? [h('b', {}, euro(k.price_gross)),
        h('small', {}, `${String(k.biometrics.gewicht).replace('.', ',')} kg × ${euro(k.price_per_kg)}${k.vat_percent ? ' + ' + String(k.vat_percent).replace('.', ',') + ' % MwSt' : ''}`)] : '–'),
      editable ? h('td', {}, killActions(k)) : null))));
}

async function viewKills() {
  await killConfig();
  state.killYear ??= String(new Date().getFullYear());
  const y = Number(state.killYear);
  const from = new Date(y, 0, 1).toISOString();
  const to = new Date(y + 1, 0, 1).toISOString();
  const { kills } = await api(`/kills?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  const years = [];
  for (let i = new Date().getFullYear(); i >= 2026; i--) years.push(String(i));
  const yearSel = h('select', { onchange: (e) => { state.killYear = e.target.value; render(); } }, years.map((v) => h('option', { value: v }, v)));
  yearSel.value = state.killYear;
  const counts = {};
  for (const k of kills) counts[k.animal_class] = (counts[k.animal_class] || 0) + 1;

  // Filter (Klick auf die Kästchen oben, Zone, Schütze, Ort) und Sortierung (Klick auf Spaltenkopf)
  const F = (state.killFilter ??= { classes: [], wrong: false, area: '', circle: '', community: '', zone: '', shooter: '', q: '' });
  const S = (state.killSort ??= { key: 'date', dir: -1 });
  const toggleClass = (c) => { F.classes = F.classes.includes(c) ? F.classes.filter((x) => x !== c) : [...F.classes, c]; render(); };
  const anyFilter = F.classes.length || F.wrong || F.area || F.circle || F.community || F.zone || F.shooter || F.q;
  const needle = F.q.trim().toLowerCase();
  const shown = kills.filter((k) =>
    (!F.classes.length || F.classes.includes(k.animal_class)) && (!F.wrong || k.wrong_kill) &&
    (!F.area || String(k.area_id) === F.area) && (!F.circle || String(k.circle_id) === F.circle) &&
    (!F.community || String(k.community_id) === F.community) &&
    (!F.zone || String(k.zone_id) === F.zone) && (!F.shooter || String(k.shooter_id) === F.shooter) &&
    (!needle || `${k.location} ${k.zone_name} ${k.community_name} ${k.shooter_first} ${k.shooter_last}`.toLowerCase().includes(needle)));
  const sortVal = {
    date: (k) => k.shot_at, class: (k) => classLabel(k.animal_class),
    zone: (k) => [k.area_name, k.circle_name, k.community_name, k.zone_name].join('\u0001').toLowerCase(),
    shooter: (k) => `${k.shooter_last} ${k.shooter_first}`, place: (k) => (k.location || '').toLowerCase(),
    shots: (k) => k.shots, price: (k) => k.price_gross ?? -1,
  }[S.key];
  shown.sort((a, b) => { const x = sortVal(a), y = sortVal(b); return (x < y ? -1 : x > y ? 1 : 0) * S.dir || (a.shot_at < b.shot_at ? 1 : -1); });
  const opts = (pairs) => [...new Map(pairs).entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([v, t]) => h('option', { value: v }, t));
  // Auswahl stufenweise: Gebiet → Entnahmekreis → Gemeinde → Zone (jeweils nur passende Einträge)
  const inArea = kills.filter((k) => !F.area || String(k.area_id) === F.area);
  const inCircle = inArea.filter((k) => !F.circle || String(k.circle_id) === F.circle);
  const inComm = inCircle.filter((k) => !F.community || String(k.community_id) === F.community);
  const sel = (key, all, pairs, reset) => {
    const el = h('select', { onchange: (e) => { F[key] = e.target.value; reset.forEach((r) => (F[r] = '')); render(); } },
      h('option', { value: '' }, all), opts(pairs));
    el.value = F[key];
    return el;
  };
  const areaCount = new Set(kills.map((k) => k.area_id)).size;
  const areaSel = state.me.role === 'admin' || areaCount > 1
    ? sel('area', 'Alle Gebiete', kills.map((k) => [String(k.area_id), k.area_name]), ['circle', 'community', 'zone']) : null;
  const circleSel = sel('circle', 'Alle Entnahmekreise', inArea.map((k) => [String(k.circle_id), k.circle_name]), ['community', 'zone']);
  const commSel = sel('community', 'Alle Gemeinden', inCircle.map((k) => [String(k.community_id), k.community_name]), ['zone']);
  const zoneSel = sel('zone', 'Alle Zonen', inComm.map((k) => [String(k.zone_id), `${k.zone_name} (${k.community_name})`]), []);
  const shooterSel = h('select', { onchange: (e) => { F.shooter = e.target.value; render(); } }, h('option', { value: '' }, 'Alle Schützen'),
    opts(inComm.map((k) => [String(k.shooter_id), `${k.shooter_last} ${k.shooter_first}`])));
  shooterSel.value = F.shooter;
  const search = h('input', { type: 'search', placeholder: 'Ort, Zone, Name …', value: F.q, style: 'min-width:180px',
    oninput: (e) => { F.q = e.target.value; clearTimeout(state.searchT); state.searchT = setTimeout(async () => { await render(); const el = document.querySelector('.killfilter input[type=search]'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 300); } });
  const chip = (label, count, { active, onclick, cls = '' }) => h('button', { type: 'button', class: `chip ${cls}${active ? ' on' : ''}`, onclick, 'aria-pressed': active ? 'true' : 'false' }, label, h('b', {}, String(count)));

  return h('div', {},
    h('div', { class: 'toolbar' }, h('h1', { style: 'margin:0' }, 'Abschüsse'), yearSel, h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'ghost', onclick: () => { state.exportKills = !state.exportKills; render(); } }, state.exportKills ? 'Export schließen' : 'Excel-Export'),
      h('a', { href: '#/abschuss/neu', class: 'btnlink primary' }, '+ Abschuss eintragen')),
    state.exportKills ? exportPanel({ id: 'kills', title: 'Excel-Export Abschüsse', groups: killExportGroups(), sheet: 'Abschüsse', file: 'Abschuesse',
      load: async (from, to) => (await api(`/kills?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)).kills.reverse() }) : null,
    h('div', { class: 'chips' },
      KILL_CFG.classes.map(([k, label]) => chip(label, counts[k] || 0, { active: F.classes.includes(k), onclick: () => toggleClass(k) })),
      chip('Gesamt', kills.length, { active: !anyFilter, cls: 'total', onclick: () => { state.killFilter = { classes: [], wrong: false, area: '', circle: '', community: '', zone: '', shooter: '', q: '' }; render(); } }),
      chip('Fehlabschüsse', kills.filter((k) => k.wrong_kill).length, { active: F.wrong, cls: 'wrong', onclick: () => { F.wrong = !F.wrong; render(); } })),
    (() => {
      const resetBtn = anyFilter ? h('button', { type: 'button', class: 'small ghost', onclick: () => { state.killFilter = { classes: [], wrong: false, area: '', circle: '', community: '', zone: '', shooter: '', q: '' }; render(); } }, 'Filter zurücksetzen') : null;
      const info = [h('span', { class: 'tag' }, anyFilter ? `${shown.length} von ${kills.length} angezeigt` : `${kills.length} Abschüsse`),
        h('span', { class: 'chip total' }, 'Summe', h('b', {}, euro(shown.reduce((t, k) => t + (k.price_gross || 0), 0))))];
      if (!isMobile()) return h('div', { class: 'toolbar killfilter' }, areaSel, circleSel, commSel, zoneSel, shooterSel, search, resetBtn, h('span', { class: 'spacer' }), info);
      const sortSel = h('select', { onchange: (e) => { const [k, d] = e.target.value.split(':'); S.key = k; S.dir = Number(d); render(); } },
        [['date:-1', 'Neueste zuerst'], ['date:1', 'Älteste zuerst'], ['class:1', 'Nach Stück'], ['zone:1', 'Nach Gebiet/Zone'], ['shooter:1', 'Nach Schütze'], ['price:-1', 'Höchster Preis zuerst']]
          .map(([v, t]) => h('option', { value: v }, t)));
      sortSel.value = `${S.key}:${S.dir}`;
      const active = [F.area, F.circle, F.community, F.zone, F.shooter, F.q].filter(Boolean).length;
      return [fold('killfilter', [h('b', {}, 'Filter & Sortierung'), active ? h('span', { class: 'badge active' }, `${active} aktiv`) : null],
        h('div', { class: 'killfilter mobilefilter' }, field('Sortierung', sortSel), areaSel, circleSel, commSel, zoneSel, shooterSel, search, resetBtn), { cls: 'filterfold' }),
        h('div', { class: 'toolbar' }, info)];
    })(),
    h('div', { class: 'card tablewrap' }, shown.length || !kills.length
      ? killTable(shown, { editable: true, sort: { ...S, onSort: (key) => { S.dir = S.key === key ? -S.dir : key === 'date' || key === 'price' || key === 'shots' ? -1 : 1; S.key = key; render(); } } })
      : h('p', { class: 'empty' }, 'Keine Abschüsse für diese Filter.')));
}

async function viewKillForm(killId, fromShotId = null) {
  KILL_CFG = null; // aktuelle Preise laden
  const cfg = await killConfig();
  const { areas } = await api('/structure');
  const zones = [];
  for (const a of areas) for (const c of a.circles) for (const cm of c.communities) for (const z of cm.zones)
    zones.push({ ...z, community: cm.name, circle: c.name, area: a.name });
  const existing = killId ? (await api(`/kills/${killId}`)).kill : null;
  const f = existing ? {
    animal_class: existing.animal_class, at: toLocalInput(existing.shot_at), zone_id: String(existing.zone_id),
    shooter_id: String(existing.shooter_id), location: existing.location, lat: existing.lat, lng: existing.lng,
    shots: existing.shots, distance_m: existing.distance_m ?? '', companions: { ...existing.companions },
    biometrics: { ...existing.biometrics }, showCompanions: Object.keys(existing.companions).length > 0,
    noCompanions: !Object.keys(existing.companions).length, wrong_kill: existing.wrong_kill,
    shot_report_id: existing.shot_report_id || null, useShotLoc: existing.loc_from_shot,
  } : {
    animal_class: '', at: toLocalInput(new Date().toISOString()), zone_id: '', shooter_id: '', location: '',
    lat: null, lng: null, shots: 1, distance_m: '', companions: {}, biometrics: {}, showCompanions: false, noCompanions: false, wrong_kill: false,
    shot_report_id: null, useShotLoc: false,
  };
  let dayShots = [];
  const applyShot = (x) => {
    f.shot_report_id = x.id; f.at = toLocalInput(x.created_at);
    if (x.zone_id) f.zone_id = String(x.zone_id);
    f.shooter_id = String(x.user_id);
    f.useShotLoc = x.lat != null; // Standort des Schützen vorschlagen
  };
  async function loadDayShots() {
    const d = (f.at || '').slice(0, 10);
    if (!d) { dayShots = []; return; }
    const { from, to } = localDayRange(d);
    try { dayShots = (await api(`/shots?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)).shots; } catch { dayShots = []; }
  }
  if (fromShotId) {
    const { shot } = await api(`/shots/${fromShotId}`);
    if (shot.kill_id) throw new Error('Diese Schussmeldung ist bereits mit einem Abschuss verknüpft.');
    applyShot(shot);
  }
  await loadDayShots();
  const priceEl = h('div', { class: 'pricebox' });
  function updatePrice() {
    const p = cfg.prices;
    const perKg = !f.animal_class ? null : f.wrong_kill ? p.wrong : f.animal_class === 'tier' ? p.tier : p.other;
    const kg = Number(String(f.biometrics.gewicht ?? '').replace(',', '.'));
    if (!f.animal_class) return priceEl.replaceChildren(h('span', { class: 'empty' }, 'Preis: bitte zuerst das Stück wählen.'));
    if (perKg == null) return priceEl.replaceChildren(h('span', { class: 'empty' }, 'Für diese Kategorie hat der Admin noch keinen Preis festgelegt.'));
    if (!f.biometrics.gewicht || !isFinite(kg) || kg <= 0) return priceEl.replaceChildren(h('span', { class: 'empty' }, `Preis: ${euro(perKg)} je kg${f.wrong_kill ? ' (Fehlabschuss)' : ''} – bitte Gewicht eintragen.`));
    const net = Math.round(kg * perKg * 100) / 100;
    const vat = p.vat || 0;
    const gross = Math.round(net * (1 + vat / 100) * 100) / 100;
    priceEl.replaceChildren(
      h('div', {}, `${String(kg).replace('.', ',')} kg × ${euro(perKg)}${f.wrong_kill ? ' (Fehlabschuss)' : ''}`, h('span', {}, euro(net))),
      h('div', {}, `MwSt ${String(vat).replace('.', ',')} %`, h('span', {}, euro(gross - net))),
      h('div', { class: 'sum' }, 'Gesamt', h('span', {}, euro(gross))));
  }
  let shooters = { suggested: [], community: [] };
  const wrap = h('div', {});
  const box = h('div', { class: 'msg', role: 'status' });

  async function loadShooters() {
    shooters = { suggested: [], community: [] };
    if (f.zone_id && f.at) {
      try { shooters = await api(`/kills/shooters?zone_id=${f.zone_id}&at=${encodeURIComponent(new Date(f.at).toISOString())}`); }
      catch (e) { showMsg(box, e.message); }
    }
    const ids = [...shooters.suggested, ...shooters.community].map((u) => String(u.id));
    if (!ids.includes(f.shooter_id)) f.shooter_id = shooters.suggested.length === 1 ? String(shooters.suggested[0].id) : (existing && f.shooter_id === String(existing.shooter_id) ? f.shooter_id : '');
    draw();
  }

  const linkedShot = () => (f.shot_report_id ? dayShots.find((x) => x.id === f.shot_report_id) : null);
  // Ort: Standort aus der Schussmeldung übernehmen (Notiz freiwillig) oder ablehnen und selbst eintragen
  function placeField() {
    const sh = linkedShot();
    const gpsBtn = h('span', { class: 'gps' },
      h('button', { type: 'button', class: 'small ghost', onclick: () => {
        if (!navigator.geolocation) return alert('Standort ist auf diesem Gerät nicht verfügbar');
        navigator.geolocation.getCurrentPosition((p) => { f.lat = +p.coords.latitude.toFixed(6); f.lng = +p.coords.longitude.toFixed(6); draw(); },
          () => alert('Standort konnte nicht ermittelt werden'), { enableHighAccuracy: true, timeout: 15000 });
      } }, '📍 Meinen Standort übernehmen'),
      f.lat != null ? h('small', {}, `${f.lat}, ${f.lng} `, h('a', { href: '#', onclick: (e) => { e.preventDefault(); f.lat = f.lng = null; draw(); } }, 'entfernen')) : null);
    const manual = (label) => h('label', { class: 'f' }, label,
      h('input', { required: true, maxlength: 200, value: f.location, placeholder: 'z.B. Flurname, Weg, Hütte', oninput: (e) => { f.location = e.target.value; } }), gpsBtn);
    if (!sh || sh.lat == null) return manual('Ort');
    const map = h('a', { href: `https://www.google.com/maps?q=${sh.lat},${sh.lng}`, target: '_blank', rel: 'noopener' }, 'Karte');
    return h('div', { class: 'f' }, 'Standort des Schützen (aus der Schussmeldung)',
      h('div', { class: 'shotloc' + (f.useShotLoc ? ' on' : ' off') },
        h('div', {}, h('b', {}, `${sh.lat.toFixed(5)}, ${sh.lng.toFixed(5)}`), sh.accuracy ? ` ±${Math.round(sh.accuracy)} m` : '', ' · ', map),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'small ' + (f.useShotLoc ? '' : 'ghost'), onclick: () => { f.useShotLoc = true; draw(); } }, 'Übernehmen'),
          h('button', { type: 'button', class: 'small ' + (f.useShotLoc ? 'ghost' : 'danger'), onclick: () => { f.useShotLoc = false; f.lat = f.lng = null; draw(); } }, 'Ablehnen'))),
      f.useShotLoc
        ? h('label', { class: 'f' }, 'Notiz zum Standort (freiwillig)',
          h('input', { maxlength: 200, value: f.location, placeholder: 'z.B. Flurname, Anschuss am Weg …', oninput: (e) => { f.location = e.target.value; } }))
        : manual('Ort – bitte selbst eintragen'));
  }

  function section(title, ...kids) { return h('div', { class: 'formsec' }, h('h3', {}, title), ...kids); }

  function draw() {
    const zoneSel = h('select', { required: true, onchange: (e) => { f.zone_id = e.target.value; loadShooters(); } },
      h('option', { value: '' }, '– Zone wählen –'),
      Object.entries(zones.reduce((g, z) => ((g[`${z.area} – ${z.community}`] ??= []).push(z), g), {}))
        .map(([g, list]) => h('optgroup', { label: g }, list.map((z) => h('option', { value: z.id }, z.name)))));
    zoneSel.value = f.zone_id;

    const sugIds = new Set(shooters.suggested.map((u) => u.id));
    const others = shooters.community.filter((u) => !sugIds.has(u.id));
    const shooterSel = h('select', { required: true, disabled: !f.zone_id, onchange: (e) => { f.shooter_id = e.target.value; } },
      h('option', { value: '' }, f.zone_id ? '– Schütze wählen –' : '– zuerst Zone wählen –'),
      shooters.suggested.length ? h('optgroup', { label: 'Vorschlag: war zu dieser Zeit in der Zone' },
        shooters.suggested.map((u) => h('option', { value: u.id }, `${u.first_name} ${u.last_name}`))) : null,
      others.length ? h('optgroup', { label: 'Weitere Benutzer der Gemeinde' },
        others.map((u) => h('option', { value: u.id }, `${u.first_name} ${u.last_name}`))) : null,
      existing && ![...shooters.suggested, ...shooters.community].some((u) => String(u.id) === String(existing.shooter_id))
        ? h('option', { value: existing.shooter_id }, `${existing.shooter_first} ${existing.shooter_last}`) : null);
    shooterSel.value = f.shooter_id;
    const shooterHint = !f.zone_id ? null
      : shooters.suggested.length ? h('small', { class: 'hint ok' }, `${shooters.suggested.length === 1 ? 'Eine Person war' : shooters.suggested.length + ' Personen waren'} laut Entnahme-Protokoll zu dieser Zeit in der Zone.`)
      : h('small', { class: 'hint warn' }, 'Laut Entnahme-Protokoll war zu dieser Zeit niemand in dieser Zone. Bitte einen Benutzer der Gemeinde zuweisen.');

    const bioDefs = f.animal_class ? cfg.biometrics[f.animal_class] : [];
    queueMicrotask(updatePrice);
    wrap.replaceChildren(form({ class: 'killform' }, async () => {
      if (!f.animal_class) throw new Error('Bitte angeben, was erlegt wurde');
      const missing = bioDefs.filter(([k, , unit]) => unit !== 'bool' && String(f.biometrics[k] ?? '').trim() === '').map(([, label]) => label);
      if (missing.length) throw new Error(`Bitte noch eintragen: ${missing.join(', ')}`);
      const hasComp = Object.values(f.companions).some((n) => n > 0);
      if (!hasComp && !f.noCompanions) throw new Error('Bitte die Begleitung des Stücks erfassen oder „Ohne Begleitung“ ankreuzen');
      const useShot = !!(linkedShot()?.lat != null && f.useShotLoc);
      const body = {
        animal_class: f.animal_class, shot_at: new Date(f.at).toISOString(), zone_id: Number(f.zone_id), shooter_id: Number(f.shooter_id),
        location: f.location, lat: useShot ? null : f.lat, lng: useShot ? null : f.lng, use_shot_location: useShot, shots: f.shots, distance_m: f.distance_m === '' ? '' : Number(f.distance_m),
        companions: hasComp ? f.companions : {}, no_companions: !hasComp, biometrics: f.biometrics, wrong_kill: f.wrong_kill, shot_report_id: f.shot_report_id,
      };
      if (existing) await api(`/kills/${killId}`, { method: 'PUT', body });
      else await api('/kills', { method: 'POST', body });
      go('abschuesse');
    },
      (() => {
        const open = dayShots.filter((x) => !x.kill_id || x.id === f.shot_report_id);
        if (!open.length && !f.shot_report_id) return null;
        return section('Schussmeldung übernehmen',
          h('div', { class: 'shotpick' }, open.map((x) => h('button', {
            type: 'button', class: x.id === f.shot_report_id ? 'sel' : 'ghost',
            onclick: () => { if (x.id === f.shot_report_id) { f.shot_report_id = null; draw(); } else { applyShot(x); loadShooters(); } },
          }, h('b', {}, fmtTime(x.created_at)), ` ${x.first_name} ${x.last_name} · ${x.zone_name || '–'}`, x.lat != null ? ' · 📍' : '')),
          ),
          h('small', { class: 'hint' }, f.shot_report_id
            ? 'Verknüpft – Uhrzeit, Zone, Schütze und Standort wurden aus der Schussmeldung übernommen und können noch angepasst werden. Erneut tippen, um die Verknüpfung zu lösen.'
            : 'Tippen, um Uhrzeit, Zone, Schütze und Standort aus einer Schussmeldung dieses Tages zu übernehmen.'));
      })(),
      section('Was wurde erlegt?',
        h('div', { class: 'classbtns' }, cfg.classes.map(([k, label]) => h('button', {
          type: 'button', class: f.animal_class === k ? 'sel' : 'ghost',
          onclick: () => { f.animal_class = k; draw(); },
        }, label)))),
      section('Wann und wo?',
        h('div', { class: 'row' },
          field('Datum und Uhrzeit', h('input', { type: 'datetime-local', required: true, value: f.at, max: toLocalInput(new Date().toISOString()),
            onchange: async (e) => { const dayChanged = e.target.value.slice(0, 10) !== f.at.slice(0, 10); f.at = e.target.value; if (dayChanged) await loadDayShots(); loadShooters(); } })),
          field('Zone', zoneSel)),
        h('div', { class: 'row' },
          h('label', { class: 'f' }, 'Schütze', shooterSel, shooterHint),
          placeField())),
      section('Schuss',
        h('div', { class: 'row' },
          h('div', { class: 'f' }, 'Abgegebene Schüsse', h('div', {}, counter(f.shots, (v) => { f.shots = v; draw(); }, 1))),
          field('Distanz des Schusses (m)', h('input', { type: 'number', required: true, min: 1, max: 1000, inputmode: 'numeric', value: f.distance_m, oninput: (e) => { f.distance_m = e.target.value; } })))),
      section('Begleitung des Stücks',
        f.showCompanions
          ? h('div', { class: 'compgrid' }, cfg.companions.map(([k, label]) => h('div', { class: 'compcell' },
            h('span', {}, label), counter(f.companions[k] || 0, (v) => { f.companions[k] = v; if (!v) delete f.companions[k]; draw(); }))))
          : h('div', { class: 'actions' },
            h('button', { type: 'button', class: 'ghost', disabled: f.noCompanions, onclick: () => { f.showCompanions = true; f.noCompanions = false; draw(); } }, '+ Begleitung erfassen'),
            h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.noCompanions, onchange: (e) => { f.noCompanions = e.target.checked; draw(); } }), 'Ohne Begleitung')),
        f.showCompanions ? h('small', { class: 'hint' }, Object.values(f.companions).some((n) => n > 0) ? `Gesamt: ${companionsText(f.companions)}` : 'Bitte mindestens ein begleitendes Stück zählen – oder Begleitung entfernen: ',
          Object.values(f.companions).some((n) => n > 0) ? null : h('a', { href: '#', onclick: (e) => { e.preventDefault(); f.showCompanions = false; f.companions = {}; draw(); } }, 'keine Begleitung')) : null),
      section('Körpermaße' + (f.animal_class ? ` – ${classLabel(f.animal_class)}` : ''),
        f.animal_class ? h('div', { class: 'biogrid' }, bioDefs.map(([k, label, unit]) => unit === 'bool'
          ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!f.biometrics[k], onchange: (e) => { f.biometrics[k] = e.target.checked; } }), label)
          : field(`${label}${unit ? ' (' + unit + ')' : ''}`, h('input', { type: 'text', required: true, inputmode: 'decimal', value: f.biometrics[k] ?? '',
            oninput: (e) => { f.biometrics[k] = e.target.value; if (k === 'gewicht') updatePrice(); } }))))
          : h('p', { class: 'empty' }, 'Bitte oben zuerst das Stück auswählen.')),
      section('Fehlabschuss und Preis',
        h('label', { class: 'check wrongcheck' }, h('input', { type: 'checkbox', checked: f.wrong_kill, onchange: (e) => { f.wrong_kill = e.target.checked; updatePrice(); } }),
          h('span', {}, h('b', {}, 'Fehlabschuss'), ' – es gilt der erhöhte Preis je kg')),
        priceEl),
      h('div', { class: 'actions' },
        h('button', { type: 'submit' }, existing ? 'Änderungen speichern' : 'Abschuss speichern'),
        h('a', { href: '#/abschuesse', class: 'btnlink' }, 'Abbrechen'))));
  }

  draw();
  updatePrice();
  loadShooters();
  return h('div', { class: 'killpage' }, h('p', {}, h('a', { href: '#/abschuesse' }, '← Alle Abschüsse')),
    h('h1', {}, existing ? 'Abschuss bearbeiten' : 'Abschuss eintragen'), box, h('div', { class: 'card' }, wrap));
}

/* ---------- Start ---------- */

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { /* ohne Push weiter */ });

(async () => {
  try { state.me = (await api('/me')).user; } catch { state.me = null; }
  render();
})();
