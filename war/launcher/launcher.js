// Galactic War fork (GPL-3.0-or-later): the launcher's page (war/launcher.mjs).
const $ = id => document.getElementById(id),
  key = document.querySelector('meta[name=launcher-key]').content;
let now = null,
  tab = '',
  busy = false;

async function ask(what, body) {
  let r;
  try {
    r = await fetch('/api/' + what, {
      method: body ? 'POST' : 'GET',
      headers: { 'x-launcher-key': key },
      body: body && JSON.stringify(body)
    });
  } catch {
    throw new Error('The launcher was closed. Start it again, then reload this page.');
  }
  const v = await r.json();
  if (!r.ok) throw new Error(v.error || 'That did not work.');
  return v;
}
const text = (e, t) => {
  if (e.textContent !== t) e.textContent = t;
};
let lastWords = '';
function trouble(why = '') {
  lastWords = why;
  worry();
}
function worry() {
  const s = now,
    missing = s && [!s.game && 'Empire at War', !s.mod && 'the Remake mod'].filter(Boolean),
    why =
      lastWords ||
      (missing?.length ? `Not found in Steam: ${missing.join(' and ')}. Give its folder under Settings.` : s?.files?.why || '');
  $('trouble').hidden = !why;
  text($('trouble'), why);
}

const link = (more = {}) =>
  now.page +
  Object.entries(more)
    .map(([k, v]) => `&${k}=${encodeURIComponent(v)}`)
    .join('');
/** A war's own page: at home straight from this computer, else over the relay. */
const joinLink = room => {
  const home = now.hosting?.room === room;
  return link({ warhost: room, lobby: home ? now.players : now.relay.address, build: now.marks.build, modmark: now.marks.mod });
};
function ready(a, href, on) {
  if (on) a.href = href;
  else a.removeAttribute('href');
  a.setAttribute('aria-disabled', String(!on));
}

function show(s) {
  now = s;
  worry();
  if (document.activeElement !== $('name')) $('name').value = s.name;
  const h = s.hosting,
    up = !!s.files?.ok;
  $('hosting').hidden = !h;
  if (h) {
    text($('hTitle'), h.title);
    const far = h.relay;
    text(
      $('hState'),
      h.state === 'starting'
        ? 'The galaxy is being made ready...'
        : h.state === 'stopping'
          ? 'Saving the war...'
          : h.state === 'failed'
            ? 'It stopped: ' + h.why
            : !far
              ? 'Open on this computer only: there is no relay.'
              : far.state === 'open'
                ? `Open to everyone ${h.listed ? 'in the list' : 'with the code'}${h.locked ? ' who knows the password' : ''}. Era ${h.era}.` +
                  (far.slowed
                    ? ' This computer has used its share of the relay for today: the war runs slowly for the others until midnight (UTC).'
                    : '') +
                  (far.direct ? ` ${far.direct} connected directly.` : '')
                : far.state === 'refused'
                  ? 'Nobody can join: ' + far.why
                  : 'Looking for the relay...' + (far.why ? ` (${far.why})` : '')
    );
    $('hFacts').hidden = h.state !== 'on';
    text($('hCode'), h.room || '');
    text($('hNames'), h.names.length ? h.names.join(', ') : 'Nobody yet');
    ready($('hPlay'), h.room && joinLink(h.room), up && h.state === 'on');
    $('hStop').disabled = h.state === 'stopping' || busy;
    text($('hStop'), h.state === 'failed' ? 'Close' : 'Save and stop');
  }
  ready($('solo'), link(), up);
  // hosting
  const wars = JSON.stringify(s.wars);
  if ($('war').dataset.of !== wars) {
    const was = $('war').value;
    $('war').dataset.of = wars;
    $('war').replaceChildren(
      new Option('A new war', ''),
      ...s.wars.map(
        w =>
          new Option(
            `${w.title} (${w.last ? 'era ' + w.last.era + ', saved ' + new Date(w.last.saved).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'not saved yet'})`,
            w.id
          )
      )
    );
    $('war').value = s.wars.some(w => w.id === was) ? was : '';
    picked();
  }
  const free = !h || h.state === 'failed';
  $('hostForm').querySelector('button').disabled = !free || !up || busy;
  text(
    $('hostNote'),
    !free
      ? 'You are hosting a war. Stop it to host another.'
      : s.relay.on
        ? 'It runs on this computer while the launcher is open, and is saved every two minutes and when you stop.'
        : 'There is no relay yet, so only browsers on this computer can join.'
  );
  // settings
  if (tab !== 'settings') {
    $('setGame').value = s.given.game;
    $('setMod').value = s.given.mod;
    $('setRelay').value = s.relay.given;
    $('setDirect').checked = s.relay.direct;
  }
  $('setGame').placeholder = s.game || 'Not found';
  $('setMod').placeholder = s.mod || 'Not found';
  $('setRelay').placeholder = s.relay.address || 'https://';
  text($('where'), s.data);
  text($('vGame'), `${s.release} (${s.marks.build})`);
  text($('vMod'), s.marks.mod || 'none');
}

function picked() {
  const w = now.wars.find(x => x.id === $('war').value);
  $('title').value = w?.title || (now.name ? now.name + '’s war' : '');
  $('slots').value = w?.slots || 12;
  $('listed').checked = w?.listed ?? true;
  $('openRow').hidden = !w?.locked;
  $('open').checked = false;
  $('password').placeholder = w?.locked ? 'It had one: type it again' : 'None: anyone may join';
}

function games({ games: list, why }) {
  const on = now.relay.on,
    note = !on
      ? 'There is no relay yet, so there is no list. You can play alone, or host for this computer.'
      : why || (list.length ? '' : 'No wars are open right now. Host one, or join a friend by code.');
  $('joinNote').hidden = !note;
  text($('joinNote'), note);
  $('games').hidden = !list.length;
  $('byCode').hidden = !on;
  $('games').tBodies[0].replaceChildren(
    ...list.map(g => {
      const row = document.createElement('tr'),
        cell = t => (row.insertCell().textContent = t);
      cell(g.name + (g.mine ? ' (yours)' : ''));
      cell(g.host);
      cell(g.era);
      cell(`${g.players} of ${g.slots}`);
      const last = row.insertCell();
      if (g.differs && !g.mine) {
        last.textContent = g.differs === 'game' ? 'Other game version' : 'Other mod version';
        last.className = 'dim';
      } else {
        const a = document.createElement('a');
        a.className = 'button';
        a.target = '_blank';
        a.rel = 'opener';
        a.textContent = g.locked && !g.mine ? 'Join (password)' : 'Join';
        a.setAttribute('aria-label', `Join ${g.name}`);
        ready(a, joinLink(g.id), !!now.files?.ok);
        last.append(a);
      }
      return row;
    })
  );
}

async function look() {
  try {
    show(await ask('state'));
    if (tab === 'join') games(await ask('games'));
  } catch (e) {
    trouble(e.message);
  }
}
async function act(what, body) {
  if (busy) return false;
  busy = true;
  trouble();
  try {
    show(await ask(what, body));
    return true;
  } catch (e) {
    trouble(e.message);
    return false;
  } finally {
    busy = false;
    look();
  }
}

function turn(to) {
  tab = to;
  for (const b of document.querySelectorAll('nav button')) b.setAttribute('aria-selected', String(b.dataset.tab === to));
  for (const p of document.querySelectorAll('main > section')) p.hidden = p.id !== to;
  look();
}
for (const b of document.querySelectorAll('nav button')) b.onclick = () => turn(b.dataset.tab);
$('name').onchange = () => act('settings', { name: $('name').value });
$('war').onchange = picked;
$('hostForm').onsubmit = async e => {
  e.preventDefault();
  const done = await act('host', {
    war: $('war').value || null,
    title: $('title').value,
    password: $('password').value,
    open: $('open').checked,
    slots: $('slots').value,
    listed: $('listed').checked
  });
  if (done) $('password').value = '';
};
$('setForm').onsubmit = e => {
  e.preventDefault();
  act('settings', { game: $('setGame').value, mod: $('setMod').value, relay: $('setRelay').value, direct: $('setDirect').checked });
};
$('hStop').onclick = () => act('stop', {});
$('hCopy').onclick = async () => {
  await navigator.clipboard.writeText($('hCode').textContent);
  text($('hCopy'), 'Copied');
  setTimeout(() => text($('hCopy'), 'Copy'), 1500);
};
$('byCode').onsubmit = e => {
  e.preventDefault();
  const code = $('code').value.trim();
  if (!/^[A-Za-z0-9_-]{6,32}$/.test(code)) return trouble('That is not a war’s code.');
  trouble();
  open(joinLink(code), '_blank');
};
$('quit').onclick = async () => {
  await ask('quit', {}).catch(() => {});
  clearInterval(timer);
  trouble('The launcher is closed. You can close this page.');
};
const timer = setInterval(look, 2500);
turn('join');
