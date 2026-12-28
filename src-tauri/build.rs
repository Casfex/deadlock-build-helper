// Copies the page into dist/ so it gets built into the app. fonts/local (Valve's fonts) is left out on purpose:
// the app reads those from the player's own game install, so the exe can be shared.
use std::{fs, path::Path};

const FILES: [&str; 27] = [
    "index.html", "css/style.css", "data/game-data.js", "data/knowledge.js", "data/evidence.js", "data/broker.js", "data/playstyle.js",
    "data/skills.js", "data/imbue.js", "data/patches.js", "data/pace.js", "data/damage.js", "js/pace.js", "js/you.js", "js/skills.js", "js/coach.js", "js/tabs.js", "js/gamecode.js", "js/fresh.js", "data/foreign.js", "js/words.js", "js/engine.js", "js/plan.js", "data/plan.js", "js/app.js", "fonts/Grenze.woff2", "fonts/OFL.txt",
];
fn main() {
    let dist = Path::new("dist");
    let _ = fs::remove_dir_all(dist);
    for file in FILES.iter().chain(["js/desktop.js", "js/auto.js"].iter()) {
        let from = Path::new("..").join(file);
        println!("cargo:rerun-if-changed={}", from.display());
        let to = dist.join(file);
        fs::create_dir_all(to.parent().unwrap()).unwrap();
        fs::copy(&from, &to).unwrap_or_else(|e| panic!("cannot copy {}: {e}", from.display()));
    }
    tauri_build::build();
}
