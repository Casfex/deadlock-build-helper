//! Reads which build you last used per hero from the small file Deadlock keeps in your Steam folder. Read-only.
use std::{collections::BTreeMap, path::Path};

/// Hero code (as in "hero_astro", without "hero_") to build id. None when the file is missing or has a new format.
pub fn last_used(steam: &Path) -> Option<BTreeMap<String, u32>> {
    let newest = std::fs::read_dir(steam.join("userdata")).ok()?.flatten()
        .map(|user| user.path().join("1422450/remote/cfg/cached_hero_builds.kv3"))
        .filter_map(|p| Some((p.metadata().ok()?.modified().ok()?, p))).max()?.1;
    parse(&std::fs::read(newest).ok()?)
}

/// Values of one kind lie together in the file, so there is a reading position per size.
struct Lane<'a> { data: &'a [u8], at: [usize; 4], end: usize }

impl<'a> Lane<'a> {
    fn new(data: &'a [u8], from: usize, counts: [usize; 4]) -> Lane<'a> {
        let (mut at, mut pos) = ([0; 4], from);
        for (i, size) in [1usize, 2, 4, 8].into_iter().enumerate() {
            if counts[i] > 0 { pos = pos.next_multiple_of(size); }
            at[i] = pos;
            pos = pos.saturating_add(counts[i].saturating_mul(size));
        }
        Lane { data, at, end: pos }
    }
    fn take(&mut self, lane: usize) -> Option<u64> {
        let size = 1 << lane;
        let bytes = self.data.get(self.at[lane]..self.at[lane] + size)?;
        self.at[lane] += size;
        Some(bytes.iter().rev().fold(0, |n, b| n << 8 | *b as u64))
    }
}

struct Doc<'a> { main: Lane<'a>, extra: Lane<'a>, types: usize, strings: Vec<String>, sizes: std::vec::IntoIter<usize> }

impl Doc<'_> {
    fn kind(&mut self) -> Option<u8> {
        let t = *self.main.data.get(self.types)?;
        self.types += if t & 0x80 != 0 { 2 } else { 1 };
        Some(if t & 0x80 != 0 { t & 0x3f } else { t })
    }
    fn text(&mut self) -> Option<String> {
        let i = self.main.take(2)? as u32 as i32;
        if i < 0 { Some(String::new()) } else { self.strings.get(i as usize).cloned() }
    }
    /// Reads one value and returns it when it is a whole number.
    fn value(&mut self, kind: u8, extra: bool, depth: usize) -> Option<Option<u64>> {
        if depth > 32 { return None; }
        let lane = if extra { &mut self.extra } else { &mut self.main };
        Some(match kind {
            1 | 7 | 13 | 14 | 17 | 18 => None,
            15 => Some(0),
            16 => Some(1),
            2 => { lane.take(0)?; None }
            5 => { lane.take(3)?; None }
            6 | 19 => { lane.take(2)?; None }
            3 | 4 => Some(lane.take(3)?),
            11 | 12 => Some(lane.take(2)?),
            20 | 21 => Some(lane.take(1)?),
            23 => Some(lane.take(0)?),
            8 => {
                for _ in 0..self.main.take(2)? { let k = self.kind()?; self.value(k, false, depth + 1)?; }
                None
            }
            10 | 24 | 25 => {
                let n = self.main.take(if kind == 10 { 2 } else { 0 })?;
                let k = self.kind()?;
                for _ in 0..n { self.value(k, kind == 25, depth + 1)?; }
                None
            }
            9 => {
                for _ in 0..self.sizes.next()? { self.text()?; let k = self.kind()?; self.value(k, false, depth + 1)?; }
                None
            }
            _ => return None,
        })
    }
}

fn parse(b: &[u8]) -> Option<BTreeMap<String, u32>> {
    if b.get(..4)? != b"\x053VK" { return None; }
    let n = |at: usize| -> Option<usize> { Some(u32::from_le_bytes(b.get(at..at + 4)?.try_into().ok()?) as usize) };
    let packed = match n(20)? { 0 => false, 1 => true, _ => return None };
    // Counts of 1, 4 and 8 byte values, then (later in the header) of 2 byte values, for each of the two parts.
    let first = [n(28)?, n(64)?, n(32)?, n(36)?];
    let second = [n(88)?, n(92)?, n(96)?, n(100)?];
    let objects = n(108)?;
    let start = 120;
    let (full1, small1, full2, small2) = (n(72)?, n(76)?, n(80)?, n(84)?);
    if full1.max(full2) > 16 << 20 { return None; }
    let part = |from: usize, small: usize, full: usize| -> Option<(Vec<u8>, usize)> {
        let len = if packed { small } else { full };
        let raw = b.get(from..from.checked_add(len)?)?;
        Some((if packed { lz4_flex::block::decompress(raw, full).ok()? } else { raw.to_vec() }, from + len))
    };
    let (a, next) = part(start, small1, full1)?;
    let (c, _) = part(next, small2, full2)?;

    let mut extra = Lane::new(&a, 0, first);
    let mut strings = Vec::new();
    for _ in 0..extra.take(2)? {
        let from = extra.at[0];
        let len = a.get(from..)?.iter().position(|x| *x == 0)?;
        strings.push(String::from_utf8_lossy(&a[from..from + len]).into_owned());
        extra.at[0] += len + 1;
    }
    let sizes: Vec<usize> = c.get(..objects.checked_mul(4)?)?.chunks_exact(4).map(|s| u32::from_le_bytes([s[0], s[1], s[2], s[3]]) as usize).collect();
    let main = Lane::new(&c, objects * 4, second);
    let mut doc = Doc { types: main.end, main, extra, strings, sizes: sizes.into_iter() };
    if doc.kind()? != 9 { return None; }
    for _ in 0..doc.sizes.next()? {
        let (name, kind) = (doc.text()?, doc.kind()?);
        if name != "LastUsedBuilds" { doc.value(kind, false, 0)?; continue; }
        if kind != 9 { return None; }
        let mut out = BTreeMap::new();
        for _ in 0..doc.sizes.next()? {
            let (hero, kind) = (doc.text()?, doc.kind()?);
            if let Some(id) = doc.value(kind, false, 1)?.and_then(|v| u32::try_from(v).ok()).filter(|v| *v > 0) {
                out.insert(hero.trim_start_matches("hero_").to_string(), id);
            }
        }
        return Some(out);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Uses this computer's own file, so it is skipped without Deadlock.
    #[test]
    fn reads_own_builds() {
        let Some(steam) = crate::game_fonts::steam_path() else { return };
        if !steam.join("userdata").is_dir() { return; }
        let Some(b) = last_used(&steam) else { panic!("file not readable") };
        println!("BUILDS {} astro {:?} inferno {:?}", b.len(), b.get("astro"), b.get("inferno"));
        assert!(b.len() > 5);
    }

    #[test]
    fn survives_broken_files() {
        assert!(parse(b"").is_none());
        assert!(parse(b"\x053VK").is_none());
        let mut junk = vec![0x05, b'3', b'V', b'K'];
        for i in 0..4000u32 { junk.push((i.wrapping_mul(2654435761) >> 24) as u8); }
        for m in 0..2 { junk[20..24].copy_from_slice(&[m, 0, 0, 0]); assert!(parse(&junk).is_none()); }
    }
}
