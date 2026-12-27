// Copies the page into dist/ so it gets built into the app. fonts/local (Valve's fonts) is left out on purpose:
// the app reads those from the player's own game install, so the exe can be shared.
use std::{fs, path::Path};

const FILES: [&str; 19] = [
    "index.html", "css/style.css", "data/game-data.js", "data/knowledge.js", "data/evidence.js", "data/broker.js", "data/playstyle.js",
    "data/skills.js", "data/imbue.js", "js/skills.js", "js/coach.js", "js/tabs.js", "js/strongest.js", "js/gamecode.js", "js/fresh.js", "js/engine.js", "js/app.js", "fonts/Grenze.woff2", "fonts/OFL.txt",
];
// Made by sim/strongest.mjs and sim/kills/make.mjs. Without them the app only misses the tab "Strongest builds", or "Most kills" in it.
const OPTIONAL: [&str; 2] = ["data/strongest.js", "data/kills.js"];

fn main() {
    let dist = Path::new("dist");
    let _ = fs::remove_dir_all(dist);
    for file in FILES.iter().chain(["js/desktop.js", "js/auto.js"].iter()).chain(OPTIONAL.iter()) {
        let from = Path::new("..").join(file);
        println!("cargo:rerun-if-changed={}", from.display());
        if OPTIONAL.contains(file) && !from.exists() { continue; }
        let to = dist.join(file);
        fs::create_dir_all(to.parent().unwrap()).unwrap();
        fs::copy(&from, &to).unwrap_or_else(|e| panic!("cannot copy {}: {e}", from.display()));
    }
    tauri_build::build();
}
