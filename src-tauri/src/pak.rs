//! Reads pictures out of Deadlock's own files on disk (VPK archives), including the player's skin mods.
//! Read-only, and never touches the running game.
use std::{collections::HashMap, fs::File, io::{Read, Seek, SeekFrom}, path::{Path, PathBuf}};

/// RGBA picture.
pub struct Picture { pub w: usize, pub h: usize, pub px: Vec<u8> }

struct Entry { archive: u16, offset: u64, len: usize, preload: Vec<u8> }
pub struct Pak { path: PathBuf, data_start: u64, entries: HashMap<String, Entry> }

fn u16_at(b: &[u8], at: usize) -> Option<usize> { Some(u16::from_le_bytes(b.get(at..at + 2)?.try_into().ok()?) as usize) }
fn u32_at(b: &[u8], at: usize) -> Option<usize> { Some(u32::from_le_bytes(b.get(at..at + 4)?.try_into().ok()?) as usize) }

impl Pak {
    /// Opens an archive and remembers only the files whose name passes `keep`.
    pub fn open(path: &Path, keep: impl Fn(&str) -> bool) -> Option<Pak> {
        let mut f = File::open(path).ok()?;
        let mut head = [0u8; 12];
        f.read_exact(&mut head).ok()?;
        if u32_at(&head, 0)? != 0x55aa1234 { return None; }
        let start = if u32_at(&head, 4)? == 2 { 28 } else { 12 };
        let tree_len = u32_at(&head, 8)?;
        if tree_len as u64 > f.metadata().ok()?.len() { return None; }
        f.seek(SeekFrom::Start(start)).ok()?;
        let mut tree = vec![0u8; tree_len];
        f.read_exact(&mut tree).ok()?;
        let mut at = 0;
        let word = |at: &mut usize| -> Option<String> {
            let end = *at + tree.get(*at..)?.iter().position(|b| *b == 0)?;
            let s = String::from_utf8_lossy(&tree[*at..end]).into_owned();
            *at = end + 1;
            Some(s)
        };
        let mut entries = HashMap::new();
        loop {
            let ext = word(&mut at)?;
            if ext.is_empty() { break; }
            loop {
                let dir = word(&mut at)?;
                if dir.is_empty() { break; }
                loop {
                    let name = word(&mut at)?;
                    if name.is_empty() { break; }
                    let pre = u16_at(&tree, at + 4)?;
                    let full = format!("{dir}/{name}.{ext}");
                    if keep(&full) {
                        entries.insert(full, Entry {
                            archive: u16_at(&tree, at + 6)? as u16, offset: u32_at(&tree, at + 8)? as u64,
                            len: u32_at(&tree, at + 12)?, preload: tree.get(at + 18..at + 18 + pre)?.to_vec(),
                        });
                    }
                    at += 18 + pre;
                }
            }
        }
        Some(Pak { path: path.to_path_buf(), data_start: start + tree_len as u64, entries })
    }

    pub fn picture(&self, name: &str) -> Option<Picture> { decode(&self.read(name)?) }

    fn read(&self, name: &str) -> Option<Vec<u8>> {
        let e = self.entries.get(name)?;
        let (path, from) = if e.archive == 0x7fff { (self.path.clone(), self.data_start + e.offset) } else {
            let file = self.path.file_name()?.to_str()?.replace("_dir.vpk", &format!("_{:03}.vpk", e.archive));
            (self.path.with_file_name(file), e.offset)
        };
        if e.len > 64 << 20 { return None; }
        let mut f = File::open(path).ok()?;
        f.seek(SeekFrom::Start(from)).ok()?;
        let mut out = e.preload.clone();
        let had = out.len();
        out.resize(had + e.len, 0);
        f.read_exact(&mut out[had..]).ok()?;
        Some(out)
    }
}

/// Decodes the largest version of a compiled Source 2 texture.
fn decode(d: &[u8]) -> Option<Picture> {
    let file_size = u32_at(d, 0)?;
    let (table, blocks) = (8 + u32_at(d, 8)?, u32_at(d, 12)?);
    let info = (0..blocks.min(32)).map(|i| table + i * 12).find(|t| d.get(*t..t + 4) == Some(b"DATA"))
        .and_then(|t| Some(t + 4 + u32_at(d, t + 4)?))?;
    let (w, h) = (u16_at(d, info + 20)?, u16_at(d, info + 22)?);
    let format = *d.get(info + 26)?;
    if w == 0 || h == 0 || w > 4096 || h > 4096 { return None; }
    let body = d.get(file_size..)?;

    for magic in [&b"\x89PNG\r\n"[..], b"RIFF"] {
        if body.starts_with(magic) {
            let im = image::load_from_memory(body).ok()?.to_rgba8();
            return Some(Picture { w: im.width() as usize, h: im.height() as usize, px: im.into_raw() });
        }
    }
    let cells = w.div_ceil(4) * h.div_ceil(4);
    let need = match format { 4 | 28 => w * h * 4, 1 => cells * 8, 2 | 20 => cells * 16, _ => return None };
    // Versions are stored from small to large, so the largest one is at the end.
    let unpacked;
    let top = if body.len() >= need { &body[body.len() - need..] } else {
        let (extra, count) = (info + 32 + u32_at(d, info + 32)?, u32_at(d, info + 36)?);
        let sizes = (0..count.min(16)).map(|i| extra + i * 12).find(|e| u32_at(d, *e) == Some(4))
            .and_then(|e| Some(e + 4 + u32_at(d, e + 4)?))?;
        let packed = u32_at(d, sizes + 4 + u32_at(d, sizes + 4)?)?;
        let from = body.len().checked_sub(packed)?;
        unpacked = lz4_flex::block::decompress(&body[from..], need).ok()?;
        if unpacked.len() != need { return None; }
        &unpacked[..]
    };
    let mut px = vec![0u8; w * h * 4];
    if matches!(format, 4 | 28) {
        px.copy_from_slice(top);
        if format == 28 { px.chunks_exact_mut(4).for_each(|p| p.swap(0, 2)); }
        return Some(Picture { w, h, px });
    }
    let size = if format == 1 { 8 } else { 16 };
    for (i, block) in top.chunks_exact(size).enumerate() {
        let (bx, by) = (i % w.div_ceil(4) * 4, i / w.div_ceil(4) * 4);
        let mut out = [0u8; 64];
        match format { 1 => bcdec_rs::bc1(block, &mut out, 16), 2 => bcdec_rs::bc3(block, &mut out, 16), _ => bcdec_rs::bc7(block, &mut out, 16) }
        for y in 0..4.min(h - by) {
            for x in 0..4.min(w - bx) {
                let to = ((by + y) * w + bx + x) * 4;
                px[to..to + 4].copy_from_slice(&out[(y * 4 + x) * 4..][..4]);
            }
        }
    }
    // Some icons keep brightness in the alpha channel and two colour differences in red and green.
    if format == 2 && d[..file_size].windows(5).any(|w| w == b"YCoCg") {
        for p in px.chunks_exact_mut(4) {
            let scale = (p[2] >> 3) as f32 + 1.0;
            let (co, cg, y) = ((p[0] as f32 - 128.0) / scale, (p[1] as f32 - 128.0) / scale, p[3] as f32);
            (p[0], p[1], p[2], p[3]) = ((y + co - cg) as u8, (y + cg) as u8, (y - co - cg) as u8, 255);
        }
    }
    // Pictures that were padded to a power of two carry their real size; the rest is only stretched edge.
    if let Some((rw, rh)) = real_size(d, info).filter(|s| s.0 > 0 && s.1 > 0 && s.0 <= w && s.1 <= h) {
        let px = (0..rh).flat_map(|y| px[y * w * 4..(y * w + rw) * 4].iter().copied()).collect();
        return Some(Picture { w: rw, h: rh, px });
    }
    Some(Picture { w, h, px })
}

fn real_size(d: &[u8], info: usize) -> Option<(usize, usize)> {
    let (extra, count) = (info + 32 + u32_at(d, info + 32)?, u32_at(d, info + 36)?);
    let e = (0..count.min(16)).map(|i| extra + i * 12).find(|e| u32_at(d, *e) == Some(3))?;
    let at = e + 4 + u32_at(d, e + 4)?;
    Some((u16_at(d, at + 2)?, u16_at(d, at + 4)?))
}
