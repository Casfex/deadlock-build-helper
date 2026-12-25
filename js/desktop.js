// Extras for the desktop app (src-tauri). Does nothing in a normal browser.
(function () {
  const tauri = window.__TAURI__;
  if (!tauri) return;
  const root = document.documentElement;

  // Deadlock's own fonts, read by the app from the player's game install. If that fails, the normal fonts stay.
  const faces = [
    ['Oracle Game', 'valveoracle-semibold.ttf', '400 700'],
    ['Retail Game', 'retaildemo-regular.otf', '400 500'], ['Retail Game', 'retaildemo-bold.otf', '600 700'],
    ['Radiance Game', 'radiance-regular.otf', '400 500'], ['Radiance Game', 'radiance-bold.otf', '600 700']
  ].map(([name, file, weight]) => new FontFace(name, 'url("http://gamefont.localhost/' + file + '")', { weight }));
  Promise.all(faces.map((f) => f.load())).then(() => {
    faces.forEach((f) => document.fonts.add(f));
    const css = getComputedStyle(root);
    const before = (name, families) => root.style.setProperty(name, families + ', ' + css.getPropertyValue(name));
    before('--poster', '"Oracle Game"');
    before('--plain', '"Retail Game", "Radiance Game"');
    before('--print', '"Retail Game", "Radiance Game"');
  }).catch(() => {});

  // Keep on top of the game. Works in borderless windowed mode.
  const KEY = 'dbh-pinned';
  let pinned = true;
  try { pinned = localStorage.getItem(KEY) !== 'no'; } catch { /* storage blocked */ }
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'pin';
  const show = () => {
    button.setAttribute('aria-pressed', String(pinned));
    button.textContent = 'Keep on top of the game: ' + (pinned ? 'on' : 'off');
  };
  const apply = () => tauri.core.invoke('set_pinned', { pinned });
  button.addEventListener('click', () => {
    pinned = !pinned;
    apply().then(() => { try { localStorage.setItem(KEY, pinned ? 'yes' : 'no'); } catch { /* storage blocked */ } },
      () => { pinned = !pinned; }).finally(show);
  });
  show();
  apply().catch(() => {});
  document.body.prepend(button);

  // F8 presses Bought and F9 presses Sold it on the Buy next card, also while the game has focus. Not while a dialog is open.
  // On another page you cannot see which item that is, so the first press only brings the card back.
  // The app may have seen the purchase before you pressed F8: then the card already shows the next item, which you did not buy.
  const press = (event, button) => tauri.event.listen(event, () => {
    if (event === 'bought' && Date.now() - (window.DBH_APP.sawBuy || 0) < 3000) return;
    const tabs = window.DBH_TABS;
    if (tabs && tabs.page() !== 'match') { if (!document.querySelector('dialog[open]')) tabs.open('match'); return; }
    if (!document.querySelector('dialog[open]')) document.querySelector('#next [data-k="' + button + '"]')?.click();
  });
  Promise.all([press('bought', 'buy'), press('sold', 'sellfirst')]).then(() => tauri.core.invoke('hotkey_ready')).then((ready) => {
    [['F8', 'hotkey', 'Bought'], ['F9', 'hotkey-sell', 'Sold it']].forEach(([key, cls, label], i) => {
      root.classList.toggle(cls, ready[i]);
      if (ready[i]) return;
      const note = document.createElement('p');
      note.className = 'hotkey-off';
      note.textContent = key + ' does not work: another program uses it. Click ' + label + ' instead.';
      button.after(note);
    });
  }).catch(() => {});
})();
