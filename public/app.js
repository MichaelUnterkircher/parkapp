'use strict';
// Parkapp – Oberfläche (ohne Framework)

const $app = document.getElementById('app');
const state = { me: null, editRanger: null, specFilter: '', specSearch: '', dayUser: '', choosingZone: false, day: null, timer: null };

const ROLE = { admin: 'Admin', ranger: 'Ranger', specialist: 'Entnahmespezialist' };
const STATUS = { pending: 'Wartet auf Freischaltung', active: 'Aktiv', rejected: 'Abgelehnt', inactive: 'Deaktiviert' };
const NAV = {
  admin: [['gebiete', 'Gebiete'], ['entnahmen', 'Entnahmen'], ['ranger', 'Ranger'], ['spezialisten', 'Entnahmespezialisten'], ['konto', 'Mein Konto']],
  ranger: [['entnahmen', 'Entnahmen'], ['gebiet', 'Mein Gebiet'], ['spezialisten', 'Entnahmespezialisten'], ['konto', 'Mein Konto']],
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
    catch (err) { showMsg(box, err.message); }
    finally { btns.forEach((b) => (b.disabled = false)); }
  });
  return f;
}
const val = (fd, k) => (fd.get(k) || '').toString();

function go(route) { if (location.hash !== '#/' + route) location.hash = '#/' + route; else render(); }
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
  const detail = /^spezialist\/(\d+)$/.exec(route);
  if (detail && allowed.includes('spezialisten')) {
    const placeholder = h('p', { class: 'loading' }, 'Lade …');
    mount(appLayout('spezialisten', placeholder));
    try { placeholder.replaceWith(await viewSpecialistDetail(Number(detail[1]))); }
    catch (err) { placeholder.replaceWith(h('div', { class: 'msg err' }, err.message)); }
    return;
  }
  const r = allowed.includes(route) ? route : allowed[0];
  if (r !== route) { history.replaceState(null, '', '#/' + r); }
  const views = { gebiete: viewStructure, ranger: viewRangers, spezialisten: viewSpecialists, gebiet: viewMyArea, konto: viewAccount, entnahme: viewOuting, entnahmen: viewOutings };
  const placeholder = h('p', { class: 'loading' }, 'Lade …');
  mount(appLayout(r, placeholder));
  try { placeholder.replaceWith(await views[r]()); }
  catch (err) { placeholder.replaceWith(h('div', { class: 'msg err' }, err.message)); }
}
function mount(node) { $app.replaceChildren(node); }

window.addEventListener('hashchange', render);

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
      viewPassword(false)));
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
      a.circles.map((c) => h('div', { class: 'circle' },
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

async function viewMyArea() {
  const { areas } = await api('/structure');
  const isSpec = state.me.role === 'specialist';
  return h('div', {},
    h('h1', {}, isSpec ? 'Meine Gemeinde' : 'Mein Zuständigkeitsbereich'),
    areas.length ? null : h('p', { class: 'empty' }, 'Dir ist noch kein Gebiet zugeordnet.'),
    areas.map((a) => h('div', { class: 'card area' },
      h('div', { class: 'tag' }, 'Gebiet'), h('h2', {}, a.name),
      a.circles.map((c) => h('div', { class: 'circle' },
        h('div', { class: 'tag' }, 'Entnahmekreis'), h('strong', {}, c.name),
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
  const [{ rangers }, { areas }] = await Promise.all([api('/rangers'), api('/structure')]);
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
    h('div', { class: 'card tablewrap' },
      rangers.length ? h('table', {},
        h('thead', {}, h('tr', {}, ['Name', 'Benutzername', 'Zuständigkeit', 'Status', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, rangers.map((r) => h('tr', {},
          h('td', {}, fullName(r), r.email ? h('small', {}, r.email) : null, r.phone ? h('small', {}, r.phone) : null),
          h('td', {}, r.username),
          h('td', {}, r.area_ids.map((id) => areaName[id]).join(', ') || '–'),
          h('td', {}, h('span', { class: 'badge ' + r.status }, STATUS[r.status]),
            r.must_change_password ? h('small', {}, 'Startpasswort noch nicht geändert') : null),
          h('td', {}, h('div', { class: 'actions' },
            h('button', { class: 'small ghost', onclick: () => { state.editRanger = r; render(); window.scrollTo(0, 0); } }, 'Bearbeiten'),
            h('button', { class: 'small ghost', onclick: () => resetPw(r) }, 'Passwort zurücksetzen')))))))
        : h('p', { class: 'empty' }, 'Noch keine Ranger angelegt.')));
}

/* ---------- Entnahmespezialisten ---------- */

async function viewSpecialists() {
  const q = state.specFilter ? `?status=${state.specFilter}` : '';
  const { specialists: all } = await api('/specialists' + q);
  const needle = state.specSearch.trim().toLowerCase();
  const specialists = needle ? all.filter((s) => [fullName(s), s.email, s.phone, s.community_name, s.username].join(' ').toLowerCase().includes(needle)) : all;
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
    h('div', { class: 'toolbar' }, search, h('span', {}, 'Status:'), filter, h('span', { class: 'spacer' }), h('span', { class: 'tag' }, `${specialists.length} Einträge`)),
    h('div', { class: 'card tablewrap' },
      specialists.length ? h('table', {},
        h('thead', {}, h('tr', {}, ['Name', 'Kontakt', 'Geburtsdatum', 'Entnahmegemeinde', 'Status', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, specialists.map((s) => h('tr', {},
          h('td', {}, h('a', { href: `#/spezialist/${s.id}`, class: 'namelink' }, fullName(s)), h('small', {}, (s.username ? s.username + ' · ' : '') + 'registriert ' + fmtDate(s.created_at))),
          h('td', {}, h('a', { href: 'mailto:' + s.email }, s.email), h('small', {}, h('a', { href: 'tel:' + s.phone.replace(/[^+0-9]/g, '') }, s.phone))),
          h('td', {}, fmtDate(s.birth_date)),
          h('td', {}, s.community_name, h('small', {}, `${s.circle_name} · ${s.area_name}`)),
          h('td', {}, h('span', { class: 'badge ' + s.status }, STATUS[s.status])),
          h('td', {}, h('div', { class: 'actions' },
            s.status === 'pending' ? [
              h('button', { class: 'small', onclick: () => setStatus(s, 'active') }, 'Freischalten'),
              h('button', { class: 'small danger', onclick: () => setStatus(s, 'rejected', `Registrierung von ${fullName(s)} ablehnen?`) }, 'Ablehnen'),
            ] : null,
            s.status === 'active' ? h('button', { class: 'small danger', onclick: () => setStatus(s, 'inactive', `${fullName(s)} deaktivieren?`) }, 'Deaktivieren') : null,
            ['rejected', 'inactive'].includes(s.status) ? h('button', { class: 'small ghost', onclick: () => setStatus(s, 'active') }, 'Aktivieren') : null))))))
        : h('p', { class: 'empty' }, 'Keine Einträge.')));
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
  const { active, zones, lock, stats } = await api('/outings/current');
  const box = h('div', { class: 'msg', role: 'status' });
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
      h('button', { class: 'bigbtn danger', onclick: () => confirm('Entnahme jetzt beenden?') && act(() => api('/outings/end', { method: 'POST', body: {} })) }, 'Entnahme beenden'));
    state.timer = setInterval(render, 60000);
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
  return h('div', { class: 'outing-wrap' }, h('h1', {}, `Hallo ${state.me.first_name}`), box, body, statsCard(stats, 'Meine Entnahmen'));
}

const mins = (m) => fmtDuration(0, m * 60000);
function statsCard(stats, title) {
  return h('div', { class: 'card' },
    h('h2', {}, title),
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
  const { specialist: s, stats, outings, now } = await api(`/specialists/${id}`);
  const facts = [
    ['E-Mail', h('a', { href: 'mailto:' + s.email }, s.email)],
    ['Telefon', h('a', { href: 'tel:' + (s.phone || '').replace(/[^+0-9]/g, '') }, s.phone || '–')],
    ['Geburtsdatum', fmtDate(s.birth_date)],
    ['Entnahmegemeinde', `${s.community_name} (${s.circle_name}, ${s.area_name})`],
    s.username && ['Benutzername', s.username],
    ['Registriert', fmtDate(s.created_at)],
    ['Status', h('span', { class: 'badge ' + s.status }, STATUS[s.status])],
  ].filter(Boolean);
  return h('div', {},
    h('p', {}, h('a', { href: '#/spezialisten' }, '← Alle Entnahmespezialisten')),
    h('h1', {}, fullName(s)),
    h('div', { class: 'grid2' },
      h('div', { class: 'card' }, h('h2', {}, 'Persönliche Daten'),
        h('dl', { class: 'facts' }, facts.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))),
      statsCard(stats, 'Entnahmen gesamt')),
    h('div', { class: 'card tablewrap' },
      h('h2', {}, `Alle Entnahmen (${outings.length})`),
      outings.length ? h('table', {},
        h('thead', {}, h('tr', {}, ['Datum', 'Zone', 'Beginn', 'Ende', 'Dauer'].map((t) => h('th', {}, t)))),
        h('tbody', {}, outings.map((o) => h('tr', {},
          h('td', {}, new Date(o.started_at).toLocaleDateString('de-DE', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })),
          h('td', {}, o.zone_name, h('small', {}, o.community_name)),
          h('td', {}, fmtTime(o.started_at)),
          h('td', {}, o.ended_at ? sinceLabel(o.ended_at, o.started_at) : h('span', { class: 'badge active' }, 'unterwegs')),
          h('td', {}, fmtDuration(o.started_at, o.ended_at || now))))))
        : h('p', { class: 'empty' }, 'Noch keine Entnahmen.')));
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
  let [{ outings: active, now }, { outings: day }] = await Promise.all([
    api('/outings/active'),
    api(`/outings?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
  ]);
  state.timer = setInterval(render, 60000);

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
    h('h1', {}, 'Entnahmen'),
    h('div', { class: 'card' },
      h('div', { class: 'toolbar' }, h('h2', { style: 'margin:0' }, 'Jetzt unterwegs'), h('span', { class: 'spacer' }),
        h('span', { class: 'badge ' + (active.length ? 'active' : 'inactive') }, `${active.length} ${active.length === 1 ? 'Person' : 'Personen'}`),
        h('span', { class: 'tag' }, `Stand ${fmtTime(now)}`)),
      active.length ? h('div', { class: 'zonegrid' }, Object.entries(byZone).map(([key, list]) => {
        const [zone, comm] = key.split('|');
        return h('div', { class: 'zonecard' },
          h('div', { class: 'tag' }, comm), h('strong', {}, zone),
          h('ul', {}, list.map((o) => h('li', {},
            h('a', { href: `#/spezialist/${o.user_id}`, class: 'namelink' }, `${o.first_name} ${o.last_name}`),
            h('small', {}, `seit ${sinceLabel(o.started_at, now)} · ${fmtDuration(o.started_at, now)} · `, tel(o.phone))))));
      })) : h('p', { class: 'empty' }, 'Derzeit ist niemand bei der Entnahme.')),
    h('div', { class: 'card tablewrap' },
      h('div', { class: 'toolbar' }, h('h2', { style: 'margin:0' }, 'Tagesübersicht'), dateInput, userSelect, h('span', { class: 'spacer' }),
        h('span', { class: 'tag' }, `${day.length} Entnahmen · ${fmtDuration(0, totalMin * 60000)} gesamt`)),
      day.length ? h('table', {},
        h('thead', {}, h('tr', {}, ['Name', 'Zone', 'Beginn', 'Ende', 'Dauer'].map((t) => h('th', {}, t)))),
        h('tbody', {}, day.map((o) => h('tr', {},
          h('td', {}, h('a', { href: `#/spezialist/${o.user_id}`, class: 'namelink' }, `${o.first_name} ${o.last_name}`), h('small', {}, tel(o.phone))),
          h('td', {}, o.zone_name, h('small', {}, `${o.community_name} · ${o.circle_name}`)),
          h('td', {}, sinceLabel(o.started_at, from)),
          h('td', {}, o.ended_at ? sinceLabel(o.ended_at, from) : h('span', { class: 'badge active' }, 'unterwegs')),
          h('td', {}, fmtDuration(o.started_at, o.ended_at || now))))))
        : h('p', { class: 'empty' }, 'An diesem Tag gab es keine Entnahmen.')));
}

/* ---------- Start ---------- */

(async () => {
  try { state.me = (await api('/me')).user; } catch { state.me = null; }
  render();
})();
