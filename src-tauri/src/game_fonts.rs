//! Reads Deadlock's own fonts from the player's install. Only reads these five files; never touches the running game.
use std::{fs, path::{Path, PathBuf}, sync::OnceLock};

const ALLOWED: [&str; 5] = [
    "valveoracle-semibold.ttf", "retaildemo-regular.otf", "retaildemo-bold.otf",
    "radiance-regular.otf", "radiance-bold.otf",
];

pub fn read(name: &str) -> Option<Vec<u8>> {
    if !ALLOWED.contains(&name) {
        return None;
    }
    static FOLDER: OnceLock<Option<PathBuf>> = OnceLock::new();
    fs::read(FOLDER.get_or_init(find_folder).as_ref()?.join(name)).ok()
}

fn find_folder() -> Option<PathBuf> {
    citadel().map(|c| c.join("panorama/fonts")).filter(|p| p.is_dir())
}

/// Deadlock's own data folder, found through Steam.
pub fn citadel() -> Option<PathBuf> {
    let steam = steam_path()?;
    let list = fs::read_to_string(steam.join("steamapps/libraryfolders.vdf")).unwrap_or_default();
    let mut libraries = library_paths(&list);
    libraries.push(steam);
    libraries.into_iter()
        .map(|l| l.join("steamapps/common/Deadlock/game/citadel"))
        .find(|p: &PathBuf| p.is_dir())
}

/// Takes every `"path"  "X:\\Folder"` line from Steam's library list.
fn library_paths(vdf: &str) -> Vec<PathBuf> {
    vdf.lines()
        .filter_map(|line| {
            let mut parts = line.split('"').skip(1).step_by(2);
            (parts.next()? == "path").then(|| parts.next())?
        })
        .map(|p| Path::new(&p.replace("\\\\", "\\")).to_path_buf())
        .collect()
}

#[cfg(windows)]
pub fn steam_path() -> Option<PathBuf> {
    let key = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER).open_subkey("Software\\Valve\\Steam").ok()?;
    key.get_value::<String, _>("SteamPath").ok().map(PathBuf::from)
}

#[cfg(not(windows))]
pub fn steam_path() -> Option<PathBuf> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_library_paths() {
        let vdf = "\"libraryfolders\"\n{\n\t\"0\"\n\t{\n\t\t\"path\"\t\t\"C:\\\\Program Files (x86)\\\\Steam\"\n\t\t\"label\"\t\t\"\"\n\t}\n\t\"1\"\n\t{\n\t\t\"path\"\t\t\"F:\\\\SteamLibrary\"\n\t}\n}";
        assert_eq!(library_paths(vdf), [PathBuf::from("C:\\Program Files (x86)\\Steam"), PathBuf::from("F:\\SteamLibrary")]);
        assert!(library_paths("garbage \" path").is_empty());
    }

    #[test]
    fn refuses_other_files() {
        assert!(read("../../../gameinfo.gi").is_none());
        assert!(read("fonts.conf").is_none());
    }
}
