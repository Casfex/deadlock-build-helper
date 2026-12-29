#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod builds;
mod diary;
#[cfg(windows)]
mod duplicate;
mod game_fonts;
mod lobby;
mod pak;
#[cfg(windows)]
mod screen;
mod report;
mod see;

use std::{sync::Mutex, time::Duration};

use tauri::{http::Response, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut, ShortcutState};

/// For F8 (bought) and F9 (sold): false when another program already uses the key.
struct HotkeyReady([bool; 2]);

#[tauri::command]
fn hotkey_ready(state: State<HotkeyReady>) -> [bool; 2] {
    state.0
}

#[tauri::command]
fn set_pinned(window: WebviewWindow, pinned: bool) -> Result<(), String> {
    window.set_always_on_top(pinned).map_err(|e| e.to_string())
}

/// Whether the player wants the app to watch the game, and whether the watcher already runs. Both under one lock: a watcher that is about
/// to stop and a player who switches watching on again cannot miss each other.
#[derive(Default)]
struct Watch { on: bool, running: bool }
static WATCH: Mutex<Watch> = Mutex::new(Watch { on: false, running: false });

impl Watch {
    /// True when a watcher must be started.
    fn switch(&mut self, on: bool) -> bool {
        self.on = on;
        let start = on && !self.running;
        self.running |= on;
        start
    }
    /// For the watcher: may it go on? After false it must stop, and a new one can start.
    fn go_on(&mut self) -> bool {
        self.running = self.on;
        self.on
    }
}

fn watch_state() -> std::sync::MutexGuard<'static, Watch> { WATCH.lock().unwrap_or_else(|e| e.into_inner()) }

/// The last copy of the damage report area. Written to disk only when the page says it was your own death.
static LAST_REPORT: Mutex<Option<see::Img>> = Mutex::new(None);

/// The last copy of the top bar: portraits and souls. Written only when a portrait cannot be recognised, to find out why.
static LAST_TOP: Mutex<Option<see::Img>> = Mutex::new(None);

#[tauri::command]
fn log_top(game: String) -> Result<(), String> {
    let Some(top) = LAST_TOP.lock().unwrap_or_else(|e| e.into_inner()).take() else { return Ok(()) };
    diary::top(&diary::root().ok_or("no folder")?, &game, &top)
}

#[tauri::command]
fn log_line(game: String, line: String) -> Result<(), String> {
    diary::line(&diary::root().ok_or("no folder")?, &game, &line)
}

#[tauri::command]
fn log_picture(game: String, number: u16) -> Result<bool, String> {
    let Some(area) = LAST_REPORT.lock().unwrap_or_else(|e| e.into_inner()).take() else { return Ok(false) };
    diary::picture(&diary::root().ok_or("no folder")?, &game, number, &report::panel(&area)).map(|_| true)
}

#[tauri::command]
fn watch(app: tauri::AppHandle, on: bool, heroes: Vec<see::Named>, items: Vec<see::Named>) {
    if watch_state().switch(on) {
        std::thread::spawn(move || {
            // Also after a crash of the watcher the page must hear it, so that "Try again" works.
            let end = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| keep_watching(&app, &heroes, &items)));
            if let Err(why) = end.unwrap_or_else(|_| Err("something went wrong while reading the screen".into())) {
                *watch_state() = Watch::default();
                let _ = app.emit("watch-failed", why);
            }
        });
    }
}

/// Follows your souls between two full looks and tells when they dropped as much as an item costs.
#[derive(Default)]
struct Drops { last: Option<u32>, before: u32, count: u32, left: u8 }

impl Drops {
    const LEAST: u32 = 500; // the cheapest item costs 800, less what came in at the same time
    const TRIES: u8 = 4; // the icon can come a moment later than the drop

    /// Which drop this is, and your souls before and after it, as long as it is worth looking for the item.
    fn next(&mut self, purse: Option<u32>) -> Option<(u32, u32, u32)> {
        let purse = purse?;
        if let Some(last) = self.last.filter(|l| purse + Self::LEAST <= *l) {
            (self.before, self.left) = (last, Self::TRIES);
            self.count += 1;
        }
        self.last = Some(purse);
        if self.left == 0 { return None; }
        self.left -= 1;
        Some((self.count, self.before, purse))
    }
}

#[cfg(windows)]
fn see_now(eyes: &see::Eyes, camera: &mut screen::Camera) -> Option<see::Reading> {
    let start = std::time::Instant::now();
    let (top, bar, how) = camera.grab()?;
    let mut copying = start.elapsed();
    let mut r = eyes.look(&top, &bar);
    r.how = how;
    let before = std::time::Instant::now();
    let area = if r.report_may_show() { camera.grab_report() } else { None };
    copying += before.elapsed();
    if let Some(area) = &area { eyes.look_at_report(area, &mut r); }
    *LAST_TOP.lock().unwrap_or_else(|e| e.into_inner()) = Some(top);
    *LAST_REPORT.lock().unwrap_or_else(|e| e.into_inner()) = area;
    r.ms = (copying.as_millis() as u32, start.elapsed().as_millis() as u32);
    Some(r)
}

#[cfg(windows)]
fn keep_watching(app: &tauri::AppHandle, heroes: &[see::Named], items: &[see::Named]) -> Result<(), String> {
    let citadel = game_fonts::citadel().ok_or("Deadlock was not found on this computer")?;
    screen::give_way_to_the_game();
    let mut sources = see::sources(&citadel);
    let mut eyes = see::Eyes::open(&citadel, heroes, items)?;
    let mut away = false;
    let steam = game_fonts::steam_path();
    let mut log = lobby::Log::new(citadel.join("console.log"));
    let mut drops = Drops::default();
    let mut camera = screen::Camera::default();
    while watch_state().go_on() {
        if let Some(list) = steam.as_deref().and_then(builds::last_used) {
            let _ = app.emit("last-builds", list);
        }
        let mut reading = see_now(&eyes, &mut camera);
        // Back in front: maybe you added a skin and started the game again. Then its portraits are new.
        if reading.is_some() && std::mem::replace(&mut away, false) {
            let now = see::sources(&citadel);
            if now != sources {
                // Unreadable, for example during an update: keep the old pictures and try again next time.
                if let Ok(new) = see::Eyes::open(&citadel, heroes, items) { (eyes, sources) = (new, now); }
                reading = see_now(&eyes, &mut camera);
            }
        }
        away |= reading.is_none();
        // Only with the game in front: after a crash the log still ends in the lobby.
        if let (true, Some(place)) = (reading.is_some(), log.look()) { let _ = app.emit("lobby", place); }
        let _ = app.emit("reading", reading); // null while Deadlock is not in front
        // Until the next full look: only your souls, twice a second. When they drop you probably bought something, so look at the items at once.
        for _ in 0..8 {
            std::thread::sleep(Duration::from_millis(500));
            if !watch_state().on { break; }
            let Some(bar) = camera.grab_bar() else { continue };
            let purse = eyes.souls_left(&bar);
            let dropped = drops.next(purse);
            // The open shop often hides your souls. Then only the items can tell that you bought something.
            if dropped.is_none() && purse.is_some() { continue; }
            let mut r = see::Reading::default();
            eyes.look_at_bar(&bar, &mut r);
            if dropped.is_none() && !r.shop { continue; }
            let (drop, before, _) = dropped.unwrap_or_default();
            let _ = app.emit("glance", see::Glance { drop, before, purse, items: r.items, maybe: r.maybe, shop: r.shop });
        }
    }
    Ok(())
}

#[cfg(not(windows))]
fn keep_watching(_: &tauri::AppHandle, _: &[see::Named], _: &[see::Named]) -> Result<(), String> {
    Err("Watching the game only works on Windows".into())
}

fn main() {
    #[cfg(windows)]
    if std::env::args().any(|a| a == "--look") {
        return look_once();
    }
    tauri::Builder::default()
        // A second start brings the open window forward instead of opening another one.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        // F8 and F9 only tell our own page that the suggested item was bought or sold. Nothing is sent to the game.
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, key, event| {
                    if event.state() == ShortcutState::Pressed {
                        let _ = app.emit(if key.key == Code::F9 { "sold" } else { "bought" }, ());
                    }
                })
                .build(),
        )
        .setup(|app| {
            let ready = [Code::F8, Code::F9].map(|key| app.global_shortcut().register(Shortcut::new(None, key)).is_ok());
            app.manage(HotkeyReady(ready));
            Ok(())
        })
        .register_uri_scheme_protocol("gamefont", |_, request| {
            let name = request.uri().path().trim_start_matches('/');
            match game_fonts::read(name) {
                Some(bytes) => Response::builder()
                    .header("Content-Type", "font/otf")
                    .header("Access-Control-Allow-Origin", "*")
                    .body(bytes),
                None => Response::builder().status(404).body(Vec::new()),
            }
            .expect("valid response")
        })
        .invoke_handler(tauri::generate_handler![set_pinned, hotkey_ready, watch, log_line, log_picture, log_top])
        .run(tauri::generate_context!())
        .expect("the window could not be opened");
}

/// `--look` writes what the app sees right now to look.json, to check it after a game update.
#[cfg(windows)]
fn look_once() {
    let names = |file: &str| -> Vec<see::Named> { std::fs::read_to_string(file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default() };
    let out = match game_fonts::citadel().ok_or("no game".to_string()).and_then(|c| see::Eyes::open(&c, &names("look-heroes.json"), &names("look-items.json"))) {
        Ok(eyes) => {
            let start = std::time::Instant::now();
            let reading = see_now(&eyes, &mut screen::Camera::default());
            serde_json::json!({ "all_ms": start.elapsed().as_millis() as u64, "reading": reading }).to_string()
        }
        Err(e) => e,
    };
    let _ = std::fs::write("look.json", out);
}

#[cfg(test)]
mod tests {
    use super::{Drops, Watch};

    /// Off and on again at any moment: there is always exactly one watcher as long as watching is on.
    #[test]
    fn switching_off_and_on_never_loses_the_watcher() {
        let mut w = Watch::default();
        assert!(w.switch(true) && !w.switch(true) && w.go_on());
        // On again before the watcher noticed: the old one goes on.
        assert!(!w.switch(false) && !w.switch(true) && w.go_on());
        // On again right after it noticed: before, nobody watched after this.
        w.switch(false);
        assert!(!w.go_on());
        assert!(w.switch(true) && w.go_on());
    }

    #[test]
    fn a_drop_in_souls_asks_for_a_few_looks() {
        let mut d = Drops::default();
        assert_eq!([Some(3000), Some(3100), None, Some(3150)].map(|p| d.next(p)), [None; 4]);
        assert_eq!(d.next(Some(1550)), Some((1, 3150, 1550)));
        assert_eq!(d.next(Some(1560)), Some((1, 3150, 1560)));
        // A second purchase right after the first is a new drop. The number may be hidden for a moment.
        assert_eq!(d.next(None), None);
        assert_eq!(d.next(Some(760)), Some((2, 1560, 760)));
        assert_eq!([Some(760), Some(770), Some(780), Some(790)].map(|p| d.next(p).is_some()), [true, true, true, false]);
        assert_eq!(d.next(Some(500)), None);
    }
}
