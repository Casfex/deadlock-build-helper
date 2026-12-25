#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod builds;
mod diary;
mod game_fonts;
mod lobby;
mod pak;
#[cfg(windows)]
mod screen;
mod report;
mod see;

use std::{sync::{atomic::{AtomicBool, Ordering}, Mutex}, time::Duration};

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

/// Whether the player wants the app to watch the game, and whether the watcher already runs.
static WATCH: AtomicBool = AtomicBool::new(false);
static RUNNING: AtomicBool = AtomicBool::new(false);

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
    WATCH.store(on, Ordering::SeqCst);
    if on && !RUNNING.swap(true, Ordering::SeqCst) {
        std::thread::spawn(move || {
            if let Err(why) = keep_watching(&app, &heroes, &items) {
                let _ = app.emit("watch-failed", why);
            }
            RUNNING.store(false, Ordering::SeqCst);
        });
    }
}

#[cfg(windows)]
fn see_now(eyes: &see::Eyes) -> Option<see::Reading> {
    let start = std::time::Instant::now();
    let (top, bar) = screen::grab()?;
    let mut copying = start.elapsed();
    let mut r = eyes.look(&top, &bar);
    let before = std::time::Instant::now();
    let area = if r.someone_down() { screen::grab_report() } else { None };
    copying += before.elapsed();
    r.damage = area.as_ref().and_then(report::read);
    *LAST_TOP.lock().unwrap_or_else(|e| e.into_inner()) = Some(top);
    *LAST_REPORT.lock().unwrap_or_else(|e| e.into_inner()) = area;
    r.ms = (copying.as_millis() as u32, start.elapsed().as_millis() as u32);
    Some(r)
}

#[cfg(windows)]
fn keep_watching(app: &tauri::AppHandle, heroes: &[see::Named], items: &[see::Named]) -> Result<(), String> {
    let citadel = game_fonts::citadel().ok_or("Deadlock was not found on this computer")?;
    screen::give_way_to_the_game();
    let eyes = see::Eyes::open(&citadel, heroes, items)?;
    let steam = game_fonts::steam_path();
    let mut log = lobby::Log::new(citadel.join("console.log"));
    while WATCH.load(Ordering::SeqCst) {
        if let Some(list) = steam.as_deref().and_then(builds::last_used) {
            let _ = app.emit("last-builds", list);
        }
        let reading = see_now(&eyes);
        // Only with the game in front: after a crash the log still ends in the lobby.
        if let (true, Some(place)) = (reading.is_some(), log.look()) { let _ = app.emit("lobby", place); }
        let _ = app.emit("reading", reading); // null while Deadlock is not in front
        std::thread::sleep(Duration::from_millis(4000));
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
            let reading = see_now(&eyes);
            serde_json::json!({ "all_ms": start.elapsed().as_millis() as u64, "reading": reading }).to_string()
        }
        Err(e) => e,
    };
    let _ = std::fs::write("look.json", out);
}
