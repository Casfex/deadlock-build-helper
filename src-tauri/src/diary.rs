//! The match log: one folder per match next to the app, with what the app saw and advised, and the damage report when you die.
//! Everything stays on this computer.
use crate::see::Img;
use std::{fs, io::Write, path::{Path, PathBuf}};

const KEEP: usize = 10;

pub fn root() -> Option<PathBuf> { Some(std::env::current_exe().ok()?.parent()?.join("matches")) }

/// Only names like "2026-12-22 23.10.05", so nothing can be written anywhere else.
fn is_match(name: &str) -> bool {
    name.len() == 19 && name.bytes().zip("0000-00-00 00.00.00".bytes()).all(|(c, want)| if want == b'0' { c.is_ascii_digit() } else { c == want })
}

fn folder(root: &Path, name: &str) -> Result<PathBuf, String> {
    if !is_match(name) { return Err("not a match name".into()); }
    let dir = root.join(name);
    if !dir.is_dir() {
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        tidy(root);
    }
    Ok(dir)
}

/// Keeps the newest matches. Removes only files this log made; a folder with anything else in it stays.
fn tidy(root: &Path) {
    let mut all: Vec<String> = fs::read_dir(root).into_iter().flatten().flatten().filter_map(|e| e.file_name().into_string().ok()).filter(|n| is_match(n)).collect();
    all.sort();
    for name in all.iter().rev().skip(KEEP) {
        let dir = root.join(name);
        for f in fs::read_dir(&dir).into_iter().flatten().flatten() {
            let n = f.file_name().to_string_lossy().into_owned();
            if n == "log.jsonl" || n == "top.png" || n.starts_with("death-") && n.ends_with(".png") { let _ = fs::remove_file(f.path()); }
        }
        let _ = fs::remove_dir(dir);
    }
}

pub fn line(root: &Path, name: &str, text: &str) -> Result<(), String> {
    let path = folder(root, name)?.join("log.jsonl");
    let mut f = fs::OpenOptions::new().create(true).append(true).open(path).map_err(|e| e.to_string())?;
    f.write_all(format!("{}\n", text.replace(['\n', '\r'], " ")).as_bytes()).map_err(|e| e.to_string())
}

pub fn picture(root: &Path, name: &str, number: u16, im: &Img) -> Result<(), String> {
    save(&folder(root, name)?.join(format!("death-{number:02}.png")), im)
}

pub fn top(root: &Path, name: &str, im: &Img) -> Result<(), String> { save(&folder(root, name)?.join("top.png"), im) }

fn save(path: &Path, im: &Img) -> Result<(), String> {
    let bytes: Vec<u8> = im.px.iter().flat_map(|p| p.map(|v| v.round().clamp(0.0, 255.0) as u8)).collect();
    image::save_buffer(path, &bytes, im.w as u32, im.h as u32, image::ExtendedColorType::Rgb8).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_and_tidies_only_its_own_files() {
        let root = std::env::temp_dir().join(format!("dbh-log-test-{}", std::process::id()));
        for bad in ["..", "../2026-12-22 23.10", "2026-12-22 23:10:05", "2026-12-22/23.10.05", ""] { assert!(line(&root, bad, "x").is_err(), "{bad}"); }
        let name = |i: usize| format!("2026-12-{:02} 20.00.00", i + 1);
        for i in 0..14 {
            line(&root, &name(i), "{\"a\":\n1}").unwrap();
            line(&root, &name(i), "{}").unwrap();
            if i == 0 { fs::write(root.join(name(0)).join("mine.txt"), "keep").unwrap(); }
        }
        picture(&root, &name(13), 1, &Img { w: 2, h: 1, px: vec![[255.0, 0.0, 10.4], [0.0; 3]] }).unwrap();
        assert_eq!(fs::read_to_string(root.join(name(13)).join("log.jsonl")).unwrap(), "{\"a\": 1}\n{}\n");
        assert_eq!(image::open(root.join(name(13)).join("death-01.png")).unwrap().to_rgb8().get_pixel(0, 0).0, [255, 0, 10]);
        assert!(root.join(name(0)).join("mine.txt").exists() && !root.join(name(1)).exists() && root.join(name(4)).exists());
        fs::remove_dir_all(root).unwrap();
    }
}
