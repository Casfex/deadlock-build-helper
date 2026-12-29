//! Recognises heroes, souls and items in a picture of the game. Pure code: no screen access, no game access.
//! All positions are for a 2560x1440 picture; other sizes are scaled to it first.
use crate::pak::{Pak, Picture};
use ab_glyph::{Font, FontRef};
use serde::{Deserialize, Serialize};
use std::path::Path;

pub const TOP: (f32, f32) = (1720.0, 176.0); // strip in the middle of the top edge
pub const BAR: (f32, f32) = (528.0, 340.0); // bottom left corner
const LEFT: f32 = 80.0; // centre of the first portrait of each team inside the top strip
const RIGHT: f32 = 1054.6;
const STEP: f32 = 117.0;
const BAND: usize = 11; // how much lower the top bar sits while you watch a teammate
const CARD: usize = 46; // half size
const ITEM: usize = 36;
const FACE: usize = 48; // the small portrait in the damage report, in a picture from report::scaled

/// Colour picture, values 0-255.
pub struct Img { pub w: usize, pub h: usize, pub px: Vec<[f32; 3]> }

impl Img {
    pub fn at(&self, x: usize, y: usize) -> [f32; 3] { self.px[y * self.w + x] }
    pub fn from_rgb(w: usize, h: usize, bytes: &[u8], stride: usize) -> Img {
        Img { w, h, px: bytes.chunks_exact(stride).map(|p| [p[0] as f32, p[1] as f32, p[2] as f32]).collect() }
    }
    /// Resizes by averaging the area each new pixel covers.
    pub fn resized(&self, w: usize, h: usize) -> Img {
        if (w, h) == (self.w, self.h) { return Img { w, h, px: self.px.clone() }; }
        let rgba: Vec<[f32; 4]> = self.px.iter().map(|p| [p[0], p[1], p[2], 255.0]).collect();
        Img { w, h, px: shrink(&rgba, self.w, self.h, w, h).iter().map(|p| [p[0], p[1], p[2]]).collect() }
    }
}

fn shrink(px: &[[f32; 4]], sw: usize, sh: usize, w: usize, h: usize) -> Vec<[f32; 4]> {
    let spans = |from: usize, to: usize| -> Vec<Vec<(usize, f32)>> {
        let k = from as f32 / to as f32;
        (0..to).map(|i| {
            let (a, b) = if k >= 1.0 { (i as f32 * k, (i + 1) as f32 * k) } else { let c = (i as f32 + 0.5) * k; (c - 0.5, c + 0.5) };
            let mut v: Vec<(usize, f32)> = (a.floor() as i32..b.ceil() as i32)
                .map(|p| (p.clamp(0, from as i32 - 1) as usize, (b.min(p as f32 + 1.0) - a.max(p as f32)).max(0.0))).collect();
            let sum: f32 = v.iter().map(|e| e.1).sum();
            v.iter_mut().for_each(|e| e.1 /= sum);
            v
        }).collect()
    };
    let (xs, ys) = (spans(sw, w), spans(sh, h));
    let mut rows = vec![[0f32; 4]; w * sh];
    for y in 0..sh { for (x, span) in xs.iter().enumerate() { for (from, k) in span { for c in 0..4 { rows[y * w + x][c] += px[y * sw + from][c] * k; } } } }
    let mut out = vec![[0f32; 4]; w * h];
    for (y, span) in ys.iter().enumerate() { for (from, k) in span { for x in 0..w { for c in 0..4 { out[y * w + x][c] += rows[from * w + x][c] * k; } } } }
    out
}

/// Sum of products, eight at a time: that is what the processor does best, and this runs millions of times per look.
fn dot(a: &[f32], b: &[f32]) -> f32 {
    #[cfg(target_arch = "x86_64")]
    if std::is_x86_feature_detected!("avx2") { return unsafe { dot_avx2(a, b) }; }
    dot_plain(a, b)
}

/// The same sum, built for processors from 2013 and later.
#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx2")]
unsafe fn dot_avx2(a: &[f32], b: &[f32]) -> f32 { dot_plain(a, b) }

#[inline(always)]
fn dot_plain(a: &[f32], b: &[f32]) -> f32 {
    let mut sum = [0f32; 8];
    for (x, y) in a.chunks_exact(8).zip(b.chunks_exact(8)) { for i in 0..8 { sum[i] += x[i] * y[i]; } }
    let rest: f32 = a.chunks_exact(8).remainder().iter().zip(b.chunks_exact(8).remainder()).map(|(x, y)| x * y).sum();
    sum.iter().sum::<f32>() + rest
}

/// `points` are the pixels that count. The rest holds the same picture laid out for speed: the three colours one after the other with 0 where a
/// pixel does not count, which pixels count, and the sums of the rows above each row (pixels, colours, colours squared).
struct Template { id: u64, w: usize, h: usize, points: Vec<(usize, usize, [f32; 3])>, flat: Vec<f32>, mask: Vec<f32>, above: Vec<[f64; 5]> }

/// A piece of the screen as large as the templates, laid out the same way.
struct Patch { x: i32, y: i32, w: usize, h: usize, flat: Vec<f32>, squares: Vec<f32> }

impl Patch {
    /// None when it sticks out at the side. Rows outside the picture are 0 and never used.
    fn cut(im: &Img, x: i32, y: i32, w: usize, h: usize) -> Option<Patch> {
        if x < 0 || x as usize + w > im.w { return None; }
        let n = w * h;
        let (mut flat, mut squares) = (vec![0f32; 3 * n], vec![0f32; n]);
        for row in 0..h {
            let at = y + row as i32;
            if at < 0 || at as usize >= im.h { continue; }
            let from = at as usize * im.w + x as usize;
            for (i, p) in im.px[from..from + w].iter().enumerate() {
                let k = row * w + i;
                (flat[k], flat[n + k], flat[2 * n + k]) = (p[0], p[1], p[2]);
                squares[k] = p[0] * p[0] + p[1] * p[1] + p[2] * p[2];
            }
        }
        Some(Patch { x, y, w, h, flat, squares })
    }
}

impl Template {
    fn new(id: u64, pic: &Picture, w: usize, use_point: impl Fn(usize, usize) -> bool) -> Template {
        let h = (w * pic.h + pic.w / 2) / pic.w;
        let rgba: Vec<[f32; 4]> = pic.px.chunks_exact(4).map(|p| [p[0] as f32, p[1] as f32, p[2] as f32, p[3] as f32]).collect();
        let points = shrink(&rgba, pic.w, pic.h, w, h).iter().enumerate()
            .map(|(i, p)| (i % w, i / w, *p)).filter(|(x, y, p)| p[3] > 200.0 && use_point(*x, *y))
            .map(|(x, y, p)| (x, y, [p[0], p[1], p[2]])).collect();
        Template::laid_out(id, w, h, points)
    }

    fn laid_out(id: u64, w: usize, h: usize, points: Vec<(usize, usize, [f32; 3])>) -> Template {
        let (mut flat, mut mask, mut above) = (vec![0f32; 3 * w * h], vec![0f32; w * h], vec![[0f64; 5]; h + 1]);
        for (x, y, c) in &points {
            let k = y * w + x;
            mask[k] = 1.0;
            above[y + 1][0] += 1.0;
            for i in 0..3 { flat[i * w * h + k] = c[i]; above[y + 1][1 + i] += c[i] as f64; above[y + 1][4] += (c[i] * c[i]) as f64; }
        }
        for y in 0..h { for i in 0..5 { above[y + 1][i] += above[y][i]; } }
        Template { id, w, h, points, flat, mask, above }
    }

    /// The same as `score`, several times faster.
    fn quick(&self, im: &Img, p: &Patch, bottom: usize) -> f32 {
        if p.w != self.w || p.h < self.h { return self.score(im, p.x, p.y, bottom); }
        let (from, to) = ((-p.y).max(0) as usize, ((bottom.min(im.h) as i32 - p.y).max(0) as usize).min(self.h));
        if from >= to { return -1.0; }
        let own: [f64; 5] = std::array::from_fn(|i| self.above[to][i] - self.above[from][i]);
        let n = own[0];
        if n < 500.0 { return -1.0; }
        let rows = from * self.w..to * self.w;
        let (size, area) = (self.w * self.h, p.w * p.h);
        let mask = &self.mask[rows.clone()];
        let mut aa = dot(mask, &p.squares[rows.clone()]) as f64;
        let (mut bb, mut ab) = (own[4], 0f64);
        for c in 0..3 {
            let seen = &p.flat[c * area + rows.start..c * area + rows.end];
            let sum = dot(mask, seen) as f64;
            ab += dot(&self.flat[c * size + rows.start..c * size + rows.end], seen) as f64 - sum * own[1 + c] / n;
            aa -= sum * sum / n;
            bb -= own[1 + c] * own[1 + c] / n;
        }
        if aa < n * 20.0 { return -1.0; } // nearly even picture
        (ab / (aa * bb + 1.0).sqrt()) as f32
    }

    /// Likeness from -1 to 1. Brightness and contrast do not matter, shapes and colours do.
    fn score(&self, im: &Img, x0: i32, y0: i32, bottom: usize) -> f32 {
        let (mut n, mut a1, mut b1) = (0f32, [0f32; 3], [0f32; 3]);
        let (mut aa, mut bb, mut ab) = (0f32, 0f32, 0f32);
        for (x, y, b) in &self.points {
            let (px, py) = (x0 + *x as i32, y0 + *y as i32);
            if px < 0 || py < 0 || px as usize >= im.w || py as usize >= bottom.min(im.h) { continue; }
            let a = im.at(px as usize, py as usize);
            n += 1.0;
            for c in 0..3 { a1[c] += a[c]; b1[c] += b[c]; aa += a[c] * a[c]; bb += b[c] * b[c]; ab += a[c] * b[c]; }
        }
        if n < 500.0 { return -1.0; }
        for c in 0..3 { aa -= a1[c] * a1[c] / n; bb -= b1[c] * b1[c] / n; ab -= a1[c] * b1[c] / n; }
        if aa < n * 20.0 { return -1.0; } // nearly even picture
        ab / (aa * bb + 1.0).sqrt()
    }

    /// Where near this place the picture looks most like it.
    fn place(&self, im: &Img, x: f32, y: f32) -> (i32, i32) {
        let (x, y) = (x.round() as i32, y.round() as i32);
        let near = (0..25).map(|i| (x + i % 5 - 2, y + i / 5 - 2)).map(|(x, y)| (self.score(im, x, y, usize::MAX), x, y));
        near.max_by(|a, b| a.0.total_cmp(&b.0)).map_or((x, y), |p| (p.1, p.2))
    }

    /// Likeness of only the small shapes: what is left of both after taking away a blurred copy. Titanic Magazine is little more than light
    /// above dark, so any horizon behind an empty slot looks like it. In real pictures the world gets at most 0.21 here and an item 0.53 or more.
    fn fine(&self, im: &Img, (x, y): (i32, i32)) -> f32 {
        const AROUND: i32 = 3;
        let (w, h) = (self.w as i32, self.h as i32);
        // For every pixel that counts: the screen, the picture.
        let mut both: Vec<Option<[f32; 6]>> = vec![None; self.w * self.h];
        for (px, py, c) in &self.points {
            let (Ok(sx), Ok(sy)) = (usize::try_from(x + *px as i32), usize::try_from(y + *py as i32)) else { continue };
            if sx < im.w && sy < im.h { let a = im.at(sx, sy); both[py * self.w + px] = Some([a[0], a[1], a[2], c[0], c[1], c[2]]); }
        }
        let (mut aa, mut bb, mut ab) = (0f32, 0f32, 0f32);
        for py in 0..h { for px in 0..w {
            let Some(own) = both[(py * w + px) as usize] else { continue };
            let (mut n, mut sum) = (0f32, [0f32; 6]);
            for qy in (py - AROUND).max(0)..=(py + AROUND).min(h - 1) { for q in &both[(qy * w + (px - AROUND).max(0)) as usize..=(qy * w + (px + AROUND).min(w - 1)) as usize] {
                if let Some(q) = q { n += 1.0; for i in 0..6 { sum[i] += q[i]; } }
            } }
            for c in 0..3 { let (a, b) = (own[c] - sum[c] / n, own[c + 3] - sum[c + 3] / n); aa += a * a; bb += b * b; ab += a * b; }
        } }
        ab / (aa * bb + 1.0).sqrt()
    }

    /// How much lighter the place is than this icon can be there. The game shows an icon as it is, or darker while the item cools down.
    /// The world behind an empty slot can have the same shapes, but then it is too light: 45 or more, against at most 8 for real icons.
    fn too_light(&self, im: &Img, (x, y): (i32, i32)) -> f32 {
        let pairs: Vec<(f32, f32)> = self.points.iter().filter_map(|(px, py, c)| {
            let (px, py) = (usize::try_from(x + *px as i32).ok()?, usize::try_from(y + *py as i32).ok()?);
            (px < im.w && py < im.h).then(|| im.at(px, py).into_iter().zip(*c))
        }).flatten().collect();
        let n = pairs.len().max(1) as f32;
        let (seen, own) = pairs.iter().fold((0.0, 0.0), |m, p| (m.0 + p.0 / n, m.1 + p.1 / n));
        let (a, b) = pairs.iter().fold((0.0, 0.0), |v, p| (v.0 + (p.0 - seen).powi(2), v.1 + (p.1 - own).powi(2)));
        let kept = (a / (b + 1.0)).sqrt().min(1.0); // 1 is the icon itself, lower is covered by the nearly black cooldown
        seen - (kept * own + (1.0 - kept) * 7.0)
    }
}

/// Scores all templates near one place: quickly for all of them, then precisely for the promising ones.
fn compare(all: &[Template], im: &Img, x: f32, y: f32, bottom: usize) -> Vec<(u64, f32)> {
    let (x, y) = (x.round() as i32, y.round() as i32);
    let (w, h) = (all.first().map_or(0, |t| t.w), all.iter().map(|t| t.h).max().unwrap_or(0));
    let score = |t: &Template, p: &Option<Patch>, dx: i32, dy: i32, bottom: usize| p.as_ref().map_or_else(|| t.score(im, x + dx, y + dy, bottom), |p| t.quick(im, p, bottom));
    let here = Patch::cut(im, x, y, w, h);
    let mut rough: Vec<(usize, f32)> = all.iter().enumerate().map(|(i, t)| (i, score(t, &here, 0, 0, bottom))).collect();
    rough.sort_by(|a, b| b.1.total_cmp(&a.1));
    let near = rough.len().min(24);
    let mut best = vec![-1f32; near];
    for (dx, dy) in (-2..=2).flat_map(|dy| (-2..=2).map(move |dx| (dx, dy))) {
        let there = Patch::cut(im, x + dx, y + dy, w, h);
        for (b, (i, _)) in best.iter_mut().zip(&rough) { *b = b.max(score(&all[*i], &there, dx, dy, bottom.min(y.max(0) as usize + all[*i].h))); }
    }
    rough.iter().enumerate().map(|(n, (i, s))| (all[*i].id, if n < near { best[n] } else { *s })).collect()
}

/// Best id with its score and the score of the best other id.
fn winner(scores: impl Iterator<Item = (u64, f32)>) -> (u64, f32, f32) {
    let mut top = (0, -1f32, -1f32);
    for (id, s) in scores {
        if id == top.0 { top.1 = top.1.max(s); }
        else if s > top.1 { top = (id, s, top.1); }
        else if s > top.2 { top.2 = s; }
    }
    top
}

#[derive(Deserialize)]
pub struct Named { pub id: u64, pub file: String, #[serde(default)] pub active: bool }

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct Player { pub hero: Option<u64>, pub souls: Option<f32>, pub me: bool, pub dead: bool }

#[derive(Serialize, Clone, Debug, Default)]
pub struct Reading {
    /// Six per side, left to right as on screen. Empty when the top bar is not visible.
    pub left: Vec<Player>, pub right: Vec<Player>,
    /// Side with the red health bars, when that is clear.
    pub enemy: Option<&'static str>,
    pub items: Vec<u64>,
    /// Items that may be there but are not certain, for example while on cooldown.
    pub maybe: Vec<u64>,
    pub shop: bool,
    /// Empty slots that are not locked.
    pub free: usize,
    /// Slots with a padlock: they open later in the match. The padlock is faint, so it can be missed.
    pub locked: usize,
    /// Souls you can spend.
    pub purse: Option<u32>,
    /// What hit you, from the report the game shows while you are dead.
    pub damage: Option<crate::report::Damage>,
    /// Which heroes did that, the most first: hero and total bar length. Troopers, towers and portraits that are not clear are left out.
    pub by: Vec<(u64, usize)>,
    /// How long copying the screen and the whole look took, in milliseconds.
    pub ms: (u32, u32),
    /// How the screen was copied: "gdi", or "dxgi" in exclusive fullscreen.
    pub how: &'static str,
    /// Heroes whose portrait has a solid background (some skin mods), which hides the mark around your own portrait.
    pub covered: Vec<u64>,
}

/// A look at the item bar only, right after your souls dropped.
#[derive(Serialize, Clone, Debug, Default)]
pub struct Glance {
    /// Tells one drop from the next.
    pub drop: u32,
    /// Souls just before the drop, and now. None while the shop hides them.
    pub before: u32, pub purse: Option<u32>,
    pub items: Vec<u64>, pub maybe: Vec<u64>,
    pub shop: bool,
}

impl Reading {
    /// The damage report may be on screen. Your portrait can still be readable then, and the top bar can be gone; only the shop hides the report.
    pub fn report_may_show(&self) -> bool { !self.shop || self.someone_down() }

    /// Someone in your team has a grey portrait: maybe you.
    fn someone_down(&self) -> bool {
        let team = match self.enemy { Some("right") => &self.left, Some(_) => &self.right, None => return false };
        team.iter().any(|p| p.hero.is_none())
    }
}

pub struct Eyes { cards: Vec<Template>, faces: Vec<Template>, items: Vec<Template>, numbers: Numbers, digits: Vec<Vec<f32>>, covered: Vec<u64> }

const NUM_W: usize = 36;
const NUM_H: usize = 24;
const NUM_SIZE: f32 = 19.0;
const K_SIZE: f32 = 14.0;

impl Eyes {
    /// `citadel` is the game's `game/citadel` folder.
    pub fn open(citadel: &Path, heroes: &[Named], items: &[Named]) -> Result<Eyes, String> {
        let keep = |n: &str| n.ends_with(".vtex_c") && (n.starts_with("panorama/images/heroes/") && (n.contains("_card") || n.ends_with("_mm_psd.vtex_c")) || n.starts_with("panorama/images/items/"));
        let mut paks = vec![Pak::open(&citadel.join("pak01_dir.vpk"), keep).ok_or("Deadlock's picture file could not be read")?];
        paks.extend(mod_files(citadel).iter().filter_map(|p| Pak::open(p, keep)));
        let (mut cards, mut faces, mut icons, mut covered) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
        for pak in &paks {
            for h in heroes {
                for kind in ["card", "card_critical", "card_gloat"] {
                    if let Some(p) = pak.picture(&format!("panorama/images/heroes/{}_{kind}_psd.vtex_c", h.file)) {
                        cards.push(Template::new(h.id, &p, CARD, |_, _| true));
                        if kind == "card" && is_solid(&p) && !covered.contains(&h.id) { covered.push(h.id); }
                    }
                }
            }
            for h in heroes {
                if let Some(p) = pak.picture(&format!("panorama/images/heroes/{}_mm_psd.vtex_c", h.file)) { faces.push(Template::new(h.id, &p, FACE, |_, _| true)); }
            }
            for i in items {
                let found = ["psd", "png"].iter().find_map(|x| pak.picture(&format!("panorama/images/items/{}_{x}.vtex_c", i.file)));
                // The top right corner is covered by the tier badge. The game draws active items as a circle, so their corners show the world behind them.
                if let Some(p) = found { icons.push(Template::new(i.id, &p, ITEM, |x, y| (x < 17 || y + 17 > x + 1 && y > 16) && (!i.active || in_circle(x, y)))); }
            }
        }
        if cards.is_empty() || icons.is_empty() { return Err("Deadlock's hero and item pictures were not found".into()); }
        let font = std::fs::read(citadel.join("panorama/fonts/valveoracle-semibold.ttf")).map_err(|_| "Deadlock's number font was not found")?;
        let unreadable = "Deadlock's number font could not be read";
        let pen = Pen { outline: FontRef::try_from_slice(&font).map_err(|_| unreadable)?, shape: rustybuzz::Face::from_slice(&font, 0).ok_or(unreadable)? };
        let mut numbers: Vec<_> = (0..100).map(|n| (n as f32 / 10.0, pen.draw(&format!("{}.{}", n / 10, n % 10), true))).collect();
        numbers.extend((10..100).map(|n| (n as f32, pen.draw(&n.to_string(), true))));
        numbers.extend((100..1000).map(|n| (n as f32 / 1000.0, pen.draw(&n.to_string(), false))));
        let digits = (0..10).map(|d| pen.digit(char::from(b'0' + d))).collect();
        Ok(Eyes { cards, faces, items: icons, numbers: Numbers::new(numbers), digits, covered })
    }

    #[cfg(test)]
    pub fn counts(&self) -> (usize, usize) { (self.cards.len(), self.items.len()) }

    /// `top` and `bar` can have any size; they show the areas TOP and BAR.
    pub fn look(&self, top: &Img, bar: &Img) -> Reading {
        let mut r = Reading { covered: self.covered.clone(), ..Default::default() };
        let mut full = top.resized(TOP.0 as usize, TOP.1 as usize);
        let watching = has_band(&full);
        if watching {
            full.px.drain(..BAND * full.w);
            full.px.resize(full.w * full.h, [0.0; 3]);
        }
        let half = full.resized(full.w / 2, full.h / 2);
        let side = |start: f32| -> Vec<Player> { (0..6).map(|i| self.player(&full, &half, start + STEP * i as f32)).collect() };
        let (mut left, mut right) = (side(LEFT), side(RIGHT));
        // The mark is on the teammate you watch then, never on you.
        if watching { left.iter_mut().chain(&mut right).for_each(|p| p.me = false); }
        // Fewer than four portraits means the bar is hidden, for example by the shop. A dead player counts too, or the bar would seem gone after a big fight.
        if left.iter().chain(&right).filter(|p| p.hero.is_some() || p.dead).count() >= 4 {
            let red = |start: f32| -> usize { (0..6).map(|i| red_bar(&full, start + STEP * i as f32)).sum() };
            let (l, r_) = (red(LEFT), red(RIGHT));
            r.enemy = if r_ > 150 && r_ > l * 4 { Some("right") } else if l > 150 && l > r_ * 4 { Some("left") } else { None };
            (r.left, r.right) = (left, right);
        }
        self.look_at_bar(bar, &mut r);
        r
    }

    /// The damage report: how much gun and spirit damage, and which heroes did it.
    pub fn look_at_report(&self, area: &Img, r: &mut Reading) {
        let im = crate::report::scaled(area);
        let bars = crate::report::bars(&im);
        r.damage = crate::report::total(&bars);
        if r.damage.is_none() { return; }
        for b in &bars {
            let (id, best, next) = self.face(&im, b);
            if best < 0.7 || best - next < 0.12 { continue; } // real portraits score 0.94 or more, troopers and towers at most 0.4
            let n = b.len[0] + b.len[1];
            match r.by.iter_mut().find(|x| x.0 == id) { Some(x) => x.1 += n, None => r.by.push((id, n)) }
        }
        r.by.sort_by(|a, b| b.1.cmp(&a.1));
    }

    fn face(&self, im: &Img, b: &crate::report::Bar) -> (u64, f32, f32) {
        let half = FACE as f32 / 2.0;
        winner(compare(&self.faces, im, b.left as f32 - 32.0 - half, b.mid as f32 - half, im.h).into_iter())
    }

    /// Only your souls: cheap enough to do twice a second.
    pub fn souls_left(&self, bar: &Img) -> Option<u32> { self.purse(&bar.resized(BAR.0 as usize, BAR.1 as usize)) }

    /// Your souls, the items and the empty slots.
    pub fn look_at_bar(&self, bar: &Img, r: &mut Reading) {
        let full_bar = bar.resized(BAR.0 as usize, BAR.1 as usize);
        r.purse = self.purse(&full_bar);
        let half = full_bar.resized(full_bar.w / 2, full_bar.h / 2);
        // The bar sits a little higher while the shop is open.
        let (normal, open) = (self.item_bar(&half, 80.5), self.item_bar(&half, 54.0));
        r.shop = open.0 > normal.0;
        (_, r.items, r.maybe, r.free, r.locked) = if r.shop { open } else { normal };
    }

    fn player(&self, full: &Img, half: &Img, cx: f32) -> Player {
        let (id, best, next) = winner(compare(&self.cards, half, cx / 2.0 - CARD as f32 / 2.0, 0.5, 63).into_iter());
        Player { hero: (best >= 0.55 && best - next >= 0.12).then_some(id), souls: self.souls(full, cx), me: is_me(full, cx), dead: is_dead(full, cx) }
    }

    fn souls(&self, im: &Img, cx: f32) -> Option<f32> {
        let mut top = (0f32, 0.7f32); // less likely than this is no answer
        for dy in -2..=2i32 {
            for dx in -3..=3i32 {
                let (x0, y0) = ((cx - NUM_W as f32 / 2.0).round() as i32 + dx, 130 + dy);
                if x0 < 0 || x0 as usize + NUM_W > im.w { continue; }
                let mut win: Vec<f32> = (0..NUM_W * NUM_H).map(|i| {
                    let p = im.at(x0 as usize + i % NUM_W, y0 as usize + i / NUM_W);
                    p[0] * 0.3 + p[1] * 0.59 + p[2] * 0.11
                }).collect();
                if !normalise(&mut win) { continue; }
                self.numbers.best(&win, &mut top);
            }
        }
        (top.1 > 0.7).then_some(top.0)
    }

    fn item_bar(&self, half: &Img, y: f32) -> (f32, Vec<u64>, Vec<u64>, usize, usize) {
        let (mut sum, mut sure, mut maybe, mut free, mut closed) = (0.0, Vec::new(), Vec::new(), 0, 0);
        for slot in 0..12 {
            let (x, y) = (17.0 + 41.0 * (slot % 6) as f32, y + 41.0 * (slot / 6) as f32);
            let contrast = contrast(half, x as usize + 3, y as usize + 3, ITEM - 6);
            let locked = is_locked(half, x as usize, y as usize);
            if !locked && contrast < 12.0 { free += 1; continue; } // an empty slot only shows a faint piece of the world behind it
            // A padlock is faint (contrast 6 to 16 in real pictures) and every item is not (32 or more), Metal Skin with its own padlock included.
            // Only these three slots start closed.
            if locked && contrast < 24.0 && matches!(slot, 5 | 10 | 11) { closed += 1; continue; }
            let scores = compare(&self.items, half, x, y, usize::MAX);
            let (id, best, next) = winner(scores.iter().copied());
            if locked && best < 0.5 { continue; }
            #[cfg(test)]
            if best > 0.3 { println!("      slot {slot}: {} {best:.2} next {next:.2} contrast {contrast:.0}", tests::label(id)); }
            let real = || self.items.iter().filter(|t| t.id == id).any(|t| { let at = t.place(half, x, y); t.too_light(half, at) < 25.0 && t.fine(half, at) >= 0.25 });
            if best >= 0.66 && best - next >= 0.1 && real() { sum += best; if !sure.contains(&id) { sure.push(id); } }
            else { maybe.extend(scores.iter().filter(|s| s.1 > 0.35).map(|s| s.0)); }
        }
        maybe.sort(); maybe.dedup();
        (sum, sure, maybe, free, closed)
    }

    /// The big light green number above the item bar.
    fn purse(&self, im: &Img) -> Option<u32> {
        let (x0, x1, y1) = (100usize, 360usize, 130usize);
        let ink = |x: usize, y: usize| { let p = im.at(x, y); (p[0] - 152.0).abs() < 60.0 && p[1] > 195.0 && (p[2] - 213.0).abs() < 55.0 && p[1] - p[0] > 45.0 };
        let mut seen = vec![false; im.w * y1];
        let mut shapes: Vec<(usize, usize, usize, usize, Vec<(usize, usize)>)> = Vec::new();
        for y in 0..y1 { for x in x0..x1 {
            if seen[y * im.w + x] || !ink(x, y) { continue; }
            seen[y * im.w + x] = true;
            let (mut todo, mut all) = (vec![(x, y)], Vec::new());
            while let Some((px, py)) = todo.pop() {
                all.push((px, py));
                for (nx, ny) in [(px + 1, py), (px - 1, py), (px, py + 1), (px, py.wrapping_sub(1))] {
                    if nx >= x0 && nx < x1 && ny < y1 && !seen[ny * im.w + nx] && ink(nx, ny) { seen[ny * im.w + nx] = true; todo.push((nx, ny)); }
                }
            }
            let (l, r) = (all.iter().map(|p| p.0).min()?, all.iter().map(|p| p.0).max()?);
            let (t, b) = (all.iter().map(|p| p.1).min()?, all.iter().map(|p| p.1).max()?);
            if (22..=36).contains(&(b - t)) && r - l <= 32 && all.len() > 60 { shapes.push((l, r, t, b, all)); }
        } }
        shapes.sort_by_key(|s| s.0);
        if shapes.is_empty() || shapes.len() > 6 { return None; }
        if shapes.windows(2).any(|w| w[1].0 - w[0].1 > 16 || w[1].3.abs_diff(w[0].3) > 8) { return None; } // not one number
        let mut value = 0;
        for (l, r, t, b, all) in &shapes {
            let mut v = to_box(all.iter().map(|(x, y)| (*x as f32 - *l as f32, *y as f32 - *t as f32, 1.0)), (r - l + 1) as f32, (b - t + 1) as f32);
            if !normalise(&mut v) { return None; }
            let mut scores: Vec<(f32, u32)> = self.digits.iter().enumerate().map(|(d, t)| (v.iter().zip(t).map(|(a, b)| a * b).sum(), d as u32)).collect();
            scores.sort_by(|a, b| b.0.total_cmp(&a.0));
            #[cfg(test)]
            println!("      digit {} {:.2} next {} {:.2}", scores[0].1, scores[0].0, scores[1].1, scores[1].0);
            if scores[0].0 < 0.7 || scores[0].0 - scores[1].0 < 0.08 { return None; }
            value = value * 10 + scores[0].1;
        }
        Some(value)
    }
}

/// All souls numbers as the game draws them. They look much alike, so a few shared shapes describe them nearly completely.
/// That gives a limit no score can pass, and only the numbers that can still win are compared in full: the outcome stays the same.
struct Numbers { all: Vec<(f32, Vec<f32>)>, shapes: Vec<Vec<f32>>, parts: Vec<[f32; SHAPES]>, rest: Vec<f32> }

const SHAPES: usize = 64;

impl Numbers {
    /// Takes as next shape what is left of the number that is described worst so far.
    fn new(all: Vec<(f32, Vec<f32>)>) -> Numbers {
        let mut left: Vec<Vec<f32>> = all.iter().map(|n| n.1.clone()).collect();
        let (mut shapes, mut parts) = (Vec::new(), vec![[0f32; SHAPES]; all.len()]);
        for k in 0..SHAPES {
            let Some((most, worst)) = left.iter().map(|l| (dot(l, l), l)).max_by(|a, b| a.0.total_cmp(&b.0)) else { break };
            if most < 1e-6 { break; }
            let shape: Vec<f32> = worst.iter().map(|v| v / most.sqrt()).collect();
            for (l, p) in left.iter_mut().zip(&mut parts) {
                p[k] = dot(l, &shape);
                l.iter_mut().zip(&shape).for_each(|(v, s)| *v -= p[k] * s);
            }
            shapes.push(shape);
        }
        let rest = left.iter().map(|l| dot(l, l).sqrt()).collect();
        Numbers { all, shapes, parts, rest }
    }

    /// Replaces `top` (number and score) when a number looks more like this piece of the screen.
    fn best(&self, win: &[f32], top: &mut (f32, f32)) {
        let mut seen = [0f32; SHAPES];
        for (v, shape) in seen.iter_mut().zip(&self.shapes) { *v = dot(win, shape); }
        let unseen = (dot(win, win) - dot(&seen, &seen)).max(0.0).sqrt();
        for (((value, t), part), rest) in self.all.iter().zip(&self.parts).zip(&self.rest) {
            if dot(&seen, part).abs() + unseen * rest + 1e-3 < top.1 { continue; } // the last bit is for rounding
            // Light text on blue and dark text on orange both count.
            let s = dot(win, t).abs();
            if s > top.1 { *top = (*value, s); }
        }
    }
}

const DIGIT: (usize, usize) = (17, 20);

/// Scales a shape to a fixed box and keeps its width as a hint, because a 1 is narrow.
fn to_box(points: impl Iterator<Item = (f32, f32, f32)>, w: f32, h: f32) -> Vec<f32> {
    let (sw, sh) = (w.ceil() as usize, h.ceil() as usize);
    let mut shape = vec![[0f32; 4]; sw * sh];
    for (x, y, v) in points { shape[(y as usize).min(sh - 1) * sw + (x as usize).min(sw - 1)] = [v; 4]; }
    let wide = ((w / h * DIGIT.1 as f32).round() as usize).clamp(3, DIGIT.0);
    let small = shrink(&shape, sw, sh, wide, DIGIT.1);
    let mut out = vec![0f32; DIGIT.0 * DIGIT.1];
    for y in 0..DIGIT.1 { for x in 0..wide { out[y * DIGIT.0 + x] = small[y * wide + x][0]; } }
    out
}

/// Inside the circle that just fits in an item slot.
fn in_circle(x: usize, y: usize) -> bool {
    let (half, dx, dy) = (ITEM as f32 / 2.0, x as f32 + 0.5, y as f32 + 0.5);
    (dx - half).powi(2) + (dy - half).powi(2) <= (half - 0.5).powi(2)
}

/// A lock is an even grey block in the middle, a little lighter than the empty slot around it.
fn is_locked(half: &Img, x: usize, y: usize) -> bool {
    let mean = |x0: usize, y0: usize, w: usize, h: usize| {
        let mut m = [0f32; 3];
        for yy in y0..y0 + h { for xx in x0..x0 + w { for c in 0..3 { m[c] += half.at(xx.min(half.w - 1), yy.min(half.h - 1))[c] / (w * h) as f32; } } }
        m
    };
    let (body, left, right, below) = (mean(x + 13, y + 20, 10, 5), mean(x + 3, y + 20, 5, 5), mean(x + 28, y + 20, 5, 5), mean(x + 13, y + 30, 10, 3));
    let up = |a: [f32; 3], b: [f32; 3]| (0..3).all(|c| (4.0..75.0).contains(&(a[c] - b[c])));
    up(body, left) && up(body, right) && up(body, below) && contrast(half, x + 14, y + 20, 5) < 8.0
}

/// How much brightness varies inside a square.
fn contrast(im: &Img, x0: usize, y0: usize, size: usize) -> f32 {
    let v: Vec<f32> = (0..size * size).map(|i| im.at((x0 + i % size).min(im.w - 1), (y0 + i / size).min(im.h - 1)).iter().sum::<f32>() / 3.0).collect();
    let mean = v.iter().sum::<f32>() / v.len() as f32;
    (v.iter().map(|x| (x - mean).powi(2)).sum::<f32>() / v.len() as f32).sqrt()
}

/// The game puts a solid square in the team colour behind your own portrait.
fn is_solid(p: &Picture) -> bool {
    [(3, 3), (97, 3), (3, 15), (97, 15)].iter().all(|(x, y)| p.px[(p.h * y / 100 * p.w + p.w * x / 100) * 4 + 3] > 200)
}

fn is_me(im: &Img, cx: f32) -> bool {
    let spot = |dx: f32, y: usize| {
        let x = ((cx + dx).max(1.0) as usize).min(im.w - 2);
        let mut m = [0f32; 3];
        for yy in y - 1..=y + 1 { for xx in x - 1..=x + 1 { for c in 0..3 { m[c] += im.at(xx, yy)[c] / 9.0; } } }
        m
    };
    let near = |a: [f32; 3], b: [f32; 3], d: f32| (0..3).all(|c| (a[c] - b[c]).abs() < d);
    let corners = [spot(-46.0, 5), spot(44.0, 5), spot(-46.0, 20), spot(44.0, 20)];
    [[212.0, 136.0, 12.0], [78.0, 120.0, 196.0]].iter().any(|team| corners.iter().all(|c| near(*c, *team, 32.0)))
}

/// While you watch a teammate, the game draws an even band in the colour of the team along the top edge, and everything in the top bar sits lower.
fn has_band(im: &Img) -> bool {
    let first = im.at(0, 0);
    let even = |p: &[f32; 3]| (0..3).all(|c| (p[c] - first[c]).abs() < 8.0);
    let (low, high) = (first[0].min(first[1]).min(first[2]), first[0].max(first[1]).max(first[2]));
    high - low > 60.0 && im.px[..(BAND - 2) * im.w].iter().all(even) // a black or grey screen is no band
}

/// Dead: the portrait is grey, with the seconds until the player is back in orange over it. This needs no known face, so it also works with a skin.
fn is_dead(im: &Img, cx: f32) -> bool {
    let (mut all, mut orange, mut grey) = (0f32, 0f32, 0f32);
    for y in 40..112 { for x in -34..34 {
        let p = im.at(((cx as i32 + x).max(0) as usize).min(im.w - 1), y);
        let (low, high) = (p[0].min(p[1]).min(p[2]), p[0].max(p[1]).max(p[2]));
        all += 1.0;
        if p[0] > 200.0 && (40.0..120.0).contains(&p[1]) && p[2] < 60.0 { orange += 1.0; } else if high - low < 28.0 { grey += 1.0; }
    } }
    // Real pictures: dead 11% orange or more and 70% grey, alive at most 1% orange. One digit is about half of two.
    orange / all > 0.035 && grey / (all - orange).max(1.0) > 0.55
}

/// Bright red pixels of the enemy health bar, left or right of a portrait.
fn red_bar(im: &Img, cx: f32) -> usize {
    (40..105).flat_map(|y| (-50..52).map(move |x| (x, y))).filter(|(x, y)| {
        let p = im.at(((cx as i32 + x).max(0) as usize).min(im.w - 1), *y);
        p[0] > 235.0 && (70.0..105.0).contains(&p[1]) && (70.0..105.0).contains(&p[2])
    }).count()
}

fn normalise(v: &mut [f32]) -> bool {
    let mean = v.iter().sum::<f32>() / v.len() as f32;
    v.iter_mut().for_each(|x| *x -= mean);
    let len = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if len < 40.0 / 255.0 { return false; }
    v.iter_mut().for_each(|x| *x /= len);
    true
}

struct Pen<'a> { outline: FontRef<'a>, shape: rustybuzz::Face<'a> }

impl Pen<'_> {
    fn digit(&self, c: char) -> Vec<f32> {
        let g = self.outline.glyph_id(c).with_scale_and_position(80.0, ab_glyph::point(0.0, 80.0));
        let Some(o) = self.outline.outline_glyph(g) else { return vec![0.0; DIGIT.0 * DIGIT.1] };
        let mut points = Vec::new();
        o.draw(|x, y, v| if v > 0.3 { points.push((x as f32, y as f32, v)) });
        let b = o.px_bounds();
        let mut out = to_box(points.into_iter(), b.width(), b.height());
        normalise(&mut out);
        out
    }

    /// Draws a souls number the way the game does: centred, with kerning and a small faint k.
    fn draw(&self, text: &str, k: bool) -> Vec<f32> {
        let em = self.shape.units_per_em() as f32;
        // (glyph, x, size, ink)
        let mut glyphs = Vec::new();
        let mut x = 0f32;
        for (t, size, ink) in [(text, NUM_SIZE, 1f32), (if k { "k" } else { "" }, K_SIZE, 0.45)] {
            let mut buffer = rustybuzz::UnicodeBuffer::new();
            buffer.push_str(t);
            let shaped = rustybuzz::shape(&self.shape, &[], buffer);
            for (i, p) in shaped.glyph_infos().iter().zip(shaped.glyph_positions()) {
                glyphs.push((ab_glyph::GlyphId(i.glyph_id as u16), x + p.x_offset as f32 * size / em, size, ink));
                x += p.x_advance as f32 * size / em;
            }
        }
        let start = (NUM_W as f32 - x) / 2.0;
        let mut out = vec![0f32; NUM_W * NUM_H];
        for (id, x, size, ink) in glyphs {
            let scale = size * self.outline.height_unscaled() / em;
            let Some(o) = self.outline.outline_glyph(id.with_scale_and_position(scale, ab_glyph::point(start + x, 18.5))) else { continue };
            let b = o.px_bounds();
            o.draw(|gx, gy, v| {
                let (px, py) = (b.min.x as i32 + gx as i32, b.min.y as i32 + gy as i32);
                if (0..NUM_W as i32).contains(&px) && (0..NUM_H as i32).contains(&py) {
                    let p = &mut out[py as usize * NUM_W + px as usize];
                    *p = p.max(v * ink);
                }
            });
        }
        normalise(&mut out);
        out
    }
}

/// The archives in those folders, in the order the game's names give them.
fn mod_files(citadel: &Path) -> Vec<std::path::PathBuf> {
    mod_folders(citadel).into_iter().flat_map(|folder| {
        let mut files: Vec<_> = std::fs::read_dir(folder).into_iter().flatten().flatten().map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|x| x == "vpk")).collect();
        files.sort();
        files
    }).collect()
}

/// Which files the pictures come from, with their size and time. Another answer than before means a new skin or an update of the game.
pub fn sources(citadel: &Path) -> Vec<(std::path::PathBuf, u64, Option<std::time::SystemTime>)> {
    std::iter::once(citadel.join("pak01_dir.vpk")).chain(mod_files(citadel))
        .map(|p| { let m = p.metadata().ok(); (p, m.as_ref().map_or(0, |m| m.len()), m.and_then(|m| m.modified().ok())) }).collect()
}

/// Mod folders that Deadlock itself loads, from its gameinfo.gi.
fn mod_folders(citadel: &Path) -> Vec<std::path::PathBuf> {
    let text = std::fs::read_to_string(citadel.join("gameinfo.gi")).unwrap_or_default();
    text.lines().map(|l| l.split("//").next().unwrap_or(""))
        .filter_map(|l| l.split_whitespace().map(|w| w.trim_matches('"')).find(|w| w.starts_with("citadel/addons") && !w.contains("..")))
        .map(|p| citadel.join(p.trim_start_matches("citadel/"))).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn png(name: &str) -> Img {
        let im = image::open(PathBuf::from("tests/pictures").join(format!("{name}.png"))).unwrap().to_rgb8();
        Img::from_rgb(im.width() as usize, im.height() as usize, im.as_raw(), 3)
    }
    fn paste(to: &mut Img, from: &Img, x0: usize) {
        for y in 0..from.h.min(to.h) { for x in 0..from.w.min(to.w - x0) { to.px[y * to.w + x0 + x] = from.at(x, y); } }
    }
    fn bar(name: &str) -> Img {
        let mut b = Img { w: 528, h: 340, px: vec![[20.0; 3]; 528 * 340] };
        let p = png(name);
        for y in 0..280 { for x in 0..528 { b.px[(y + 60) * 528 + x] = p.at(x, y); } }
        b
    }
    fn names() -> (Vec<Named>, Vec<Named>) {
        let text = std::fs::read_to_string("../data/game-data.js").unwrap();
        let (mut h, mut i) = (Vec::new(), Vec::new());
        for line in text.lines() {
            let Some(id) = line.split("\"id\":").nth(1).and_then(|s| s.split(',').next()).and_then(|s| s.parse().ok()) else { continue };
            let Some(path) = line.split("/images/").nth(1).and_then(|s| s.split('.').next()) else { continue };
            if let Some(f) = path.strip_prefix("heroes/") { h.push(Named { id, file: f.trim_end_matches("_sm").trim_end_matches("_card").into(), active: false }); }
            if let Some(f) = path.strip_prefix("items/") { i.push(Named { id, file: f.into(), active: line.contains("\"active\":true") }); }
        }
        (h, i)
    }
    pub fn label(id: u64) -> String {
        std::fs::read_to_string("../data/game-data.js").unwrap().lines().find(|l| l.contains(&format!("\"id\":{id},")))
            .and_then(|l| l.split("\"name\":\"").nth(1)?.split('"').next().map(String::from)).unwrap_or_default()
    }

    /// Every item in the shop needs a picture, or it can never be seen in the item bar.
    #[test]
    fn every_item_has_a_picture() {
        let Some(citadel) = crate::game_fonts::citadel() else { return };
        let (h, i) = names();
        let eyes = Eyes::open(&citadel, &h, &i).unwrap();
        let none: Vec<String> = i.iter().filter(|x| !eyes.items.iter().any(|t| t.id == x.id)).map(|x| format!("{} {}", label(x.id), x.file)).collect();
        assert!(none.is_empty(), "{none:#?}");
    }

    /// Puts every item in the bar. None may be taken for a locked or an empty slot, and none for another item.
    #[test]
    fn every_item_is_seen_in_the_bar() {
        let Some(citadel) = crate::game_fonts::citadel() else { return };
        let (h, i) = names();
        let eyes = Eyes::open(&citadel, &h, &i).unwrap();
        let mut wrong = Vec::new();
        for all in eyes.items.chunks(6) {
            let mut bar = Img { w: BAR.0 as usize / 2, h: BAR.1 as usize / 2, px: vec![[30.0; 3]; (BAR.0 as usize / 2) * (BAR.1 as usize / 2)] };
            for (slot, t) in all.iter().enumerate() {
                let (x0, y0) = (17 + 41 * slot, 81);
                for (x, y, p) in &t.points { let w = bar.w; bar.px[(y0 + y) * w + x0 + x] = *p; }
            }
            let (_, seen, _, _, closed) = eyes.item_bar(&bar, 80.5);
            if closed > 0 { wrong.push("an item taken for a padlock".into()); }
            for t in all { if !seen.contains(&t.id) { wrong.push(label(t.id)); } }
        }
        assert!(wrong.is_empty(), "{wrong:#?}");
    }

    /// The world behind an empty slot is often light above and dark below. That is no item.
    #[test]
    fn a_horizon_is_no_item() {
        let Some(citadel) = crate::game_fonts::citadel() else { return };
        let (h, i) = names();
        let eyes = Eyes::open(&citadel, &h, &i).unwrap();
        let (w, h) = (BAR.0 as usize / 2, BAR.1 as usize / 2);
        for (sky, ground) in [([190.0, 160.0, 125.0], [75.0, 45.0, 15.0]), ([150.0, 150.0, 150.0], [40.0, 40.0, 40.0]), ([90.0, 70.0, 50.0], [20.0, 12.0, 5.0])] {
            for at in 8..26 {
                let world = |k: usize| { let (x, row) = ((k % w) as f32, (k / w + 2) % 41); let line = at as f32 + (x / 13.0).sin() * 3.0; if (row as f32) < line { sky } else { ground } };
                let bar = Img { w, h, px: (0..w * h).map(world).collect() };
                let (_, seen, ..) = eyes.item_bar(&bar, 80.5);
                assert!(seen.is_empty(), "{:?} at {at}", seen.iter().map(|i| label(*i)).collect::<Vec<_>>());
            }
        }
    }

    /// Draws every active item as the game does, a circle with the world in its corners, in every slot and before different worlds.
    #[test]
    fn round_items_are_seen_before_any_world() {
        let Some(citadel) = crate::game_fonts::citadel() else { return };
        let (h, i) = names();
        let eyes = Eyes::open(&citadel, &h, &i).unwrap();
        let pak = Pak::open(&citadel.join("pak01_dir.vpk"), |n| n.starts_with("panorama/images/items/")).unwrap();
        let active: Vec<&Named> = i.iter().filter(|x| x.active).collect();
        assert!(active.len() > 40, "only {} active items", active.len());
        let (mut missed, mut wrong) = (std::collections::BTreeMap::new(), Vec::new());
        for (n, item) in active.iter().enumerate() {
            let p = ["psd", "png"].iter().find_map(|x| pak.picture(&format!("panorama/images/items/{}_{x}.vtex_c", item.file))).unwrap();
            let icon = Template::new(item.id, &p, ITEM, in_circle);
            for (world, (base, swing)) in [(30.0, 10.0), (90.0, 40.0), (150.0, 60.0), (215.0, 35.0)].into_iter().enumerate() {
                let (w, h) = (BAR.0 as usize / 2, BAR.1 as usize / 2);
                let mut bar = Img { w, h, px: (0..w * h).map(|k| {
                    let (x, y) = ((k % w) as f32, (k / w) as f32);
                    let v = base + swing * ((x / 9.0 + n as f32).sin() * (y / 13.0 + world as f32).cos());
                    [v, v * 0.95, v * 0.85]
                }).collect() };
                let slot = (n + world * 5) % 12;
                let (x0, y0) = (17 + 41 * (slot % 6), 81 + 41 * (slot / 6));
                for (x, y, c) in &icon.points { bar.px[(y0 + y) * w + x0 + x] = *c; }
                let (_, seen, _, _, _) = eyes.item_bar(&bar, 80.5);
                if !seen.contains(&item.id) { *missed.entry(label(item.id)).or_insert(0) += 1; }
                for s in seen { if s != item.id { wrong.push(format!("{} taken for {}", label(item.id), label(s))); } }
            }
        }
        println!("missed {} of {}: {missed:?}", missed.values().sum::<i32>(), active.len() * 4);
        assert!(missed.is_empty() && wrong.is_empty(), "missed {missed:?} wrong {wrong:?}");
    }

    /// A skin that is added, replaced or removed must be noticed, and only then.
    #[test]
    fn notices_new_skins() {
        let citadel = std::env::temp_dir().join(format!("dbh-skins-{}", std::process::id()));
        let addons = citadel.join("addons/mine");
        std::fs::create_dir_all(&addons).unwrap();
        std::fs::write(citadel.join("gameinfo.gi"), "Game citadel/addons/mine").unwrap();
        std::fs::write(citadel.join("pak01_dir.vpk"), "game").unwrap();
        let mut last = sources(&citadel);
        let mut changed = || { let now = sources(&citadel); let is = now != last; last = now; is };
        assert!(!changed());
        std::fs::write(addons.join("pak07_dir.vpk"), "skin").unwrap();
        assert!(changed() && !changed());
        std::fs::write(addons.join("pak07_dir.vpk"), "another skin").unwrap();
        assert!(changed() && !changed());
        std::fs::remove_file(addons.join("pak07_dir.vpk")).unwrap();
        assert!(changed() && !changed());
        std::fs::remove_dir_all(citadel).unwrap();
    }

    /// Every portrait, from skin mods too, must be a whole picture in the usual shape. Skipped without Deadlock.
    #[test]
    fn portraits_have_the_right_shape() {
        let Some(citadel) = crate::game_fonts::citadel() else { return };
        let mut folders = vec![citadel.join("pak01_dir.vpk")];
        for f in mod_folders(&citadel) { folders.extend(std::fs::read_dir(f).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "vpk"))); }
        for path in folders {
            let Some(pak) = Pak::open(&path, |n| n.starts_with("panorama/images/heroes/") && n.contains("_card")) else { continue };
            for h in names().0 {
                let Some(p) = pak.picture(&format!("panorama/images/heroes/{}_card_psd.vtex_c", h.file)) else { continue };
                let shape = p.h as f32 / p.w as f32;
                if is_solid(&p) { println!("SOLID {} {}x{} {:?}", h.file, p.w, p.h, path.file_name().unwrap()); }
                assert!((1.2..1.5).contains(&shape), "{} {}x{} in {path:?}", h.file, p.w, p.h);
            }
        }
    }

    /// Uses the installed game, so it is skipped on a computer without Deadlock, and without the private pictures.
    /// Draws a report with every hero in it, on the dark panel of the game. Nobody may be missed or taken for someone else.
    #[test]
    fn every_hero_is_seen_in_the_report() {
        let Some(citadel) = crate::game_fonts::citadel() else { return };
        let (h, i) = names();
        let eyes = Eyes::open(&citadel, &h, &i).unwrap();
        for one in &h { assert!(eyes.faces.iter().any(|f| f.id == one.id), "no portrait of {}", label(one.id)); }
        for f in &eyes.faces {
            let mut a = Img { w: 640, h: 830, px: vec![[30.0, 38.0, 22.0]; 640 * 830] };
            for (row, len) in [(0, 200), (1, 90)] {
                let top = 107 + row * 51;
                for y in top..top + 45 { for x in 243..243 + len { a.px[y * 640 + x] = [138.0, 85.0, 179.0]; } }
                if row == 0 { for (x, y, c) in &f.points { a.px[(top + 22 + y - 24) * 640 + 243 - 56 + x] = *c; } }
            }
            let mut r = Reading::default();
            eyes.look_at_report(&a, &mut r);
            assert_eq!(r.by, vec![(f.id, 200)], "{}", label(f.id)); // the second bar has no portrait
        }
    }

    /// Real reports from the match log on this computer: private, so skipped when they are not there.
    #[test]
    fn reads_who_hit_you() {
        for (name, want) in [("2026-12-26 21.09.25/death-05", vec!["Yamato", "The Doorman"]), ("2026-12-26 21.09.25/death-06", vec!["Seven"]), ("2026-12-25 20.16.36/death-01", vec!["Abrams"])] {
            let (Some(citadel), Ok(p)) = (crate::game_fonts::citadel(), image::open(format!("../app/matches/{name}.png"))) else { continue };
            let (h, i) = names();
            let (eyes, p) = (Eyes::open(&citadel, &h, &i).unwrap(), p.to_rgb8());
            let p = Img::from_rgb(p.width() as usize, p.height() as usize, p.as_raw(), 3);
            let mut a = Img { w: 640, h: 830, px: vec![[20.0; 3]; 640 * 830] };
            for y in 0..p.h { for x in 0..p.w { a.px[y * 640 + 172 + x] = p.at(x, y); } }
            let (mut r, t) = (Reading::default(), std::time::Instant::now());
            eyes.look_at_report(&a, &mut r);
            println!("{name}: {:?} in {:?}", r.by, t.elapsed());
            assert_eq!(r.by.iter().map(|x| label(x.0)).collect::<Vec<_>>(), want, "{name}");
        }
    }

    #[test]
    fn reads_real_match_pictures() {
        if !Path::new("tests/pictures").exists() { return; }
        let Some(citadel) = crate::game_fonts::citadel() else { return };
        let (h, i) = names();
        let t = std::time::Instant::now();
        let eyes = Eyes::open(&citadel, &h, &i).unwrap();
        println!("{} heroes, {} items, templates {:?} in {:?}", h.len(), i.len(), eyes.counts(), t.elapsed());
        let team = ["Infernus", "Grey Talon", "Paradox", "Pocket", "Vindicta", "Holliday"];
        let foes = ["Celeste", "Ivy", "Yamato", "Rat King", "Graves", "Haze"];
        let mut wrong = Vec::new();
        for (set, souls, items) in [
            ("a", [2.3, 2.9, 2.6, 2.5, 2.3, 2.2, 2.7, 2.3, 3.1, 2.3, 2.5, 2.5], vec!["Headshot Booster"]),
            ("b", [8.4, 8.3, 8.1, 8.0, 8.1, 7.5, 8.0, 7.7, 7.6, 9.2, 7.1, 6.9], vec!["Restorative Shot", "Battle Vest", "Headshot Booster", "Rapid Recharge"]),
            ("c", [9.7, 8.9, 8.6, 8.3, 9.1, 8.2, 8.2, 7.9, 9.0, 10.0, 7.9, 7.2], vec!["Restorative Shot", "Battle Vest", "Headshot Booster", "Rapid Recharge"]),
            ("d", [13., 13., 16., 12., 13., 14., 16., 13., 15., 17., 13., 13.], vec!["Battle Vest", "Recharging Rush", "Rapid Recharge", "Headshot Booster", "Quicksilver Reload", "Swift Striker"]),
        ] {
            let mut top = Img { w: 1720, h: 176, px: vec![[40.0; 3]; 1720 * 176] };
            paste(&mut top, &png(&format!("{set}_team")), 2);
            paste(&mut top, &png(&format!("{set}_enemy")), 987);
            let bar = bar(if set == "b" { "b_items_shop" } else { ["a_items", "", "c_items", "d_items"][(set.as_bytes()[0] - b'a') as usize] });
            let t = std::time::Instant::now();
            let r = eyes.look(&top, &bar);
            println!("{set}: {:?} enemy {:?} shop {} items {:?}", t.elapsed(), r.enemy, r.shop, r.items.iter().map(|i| label(*i)).collect::<Vec<_>>());
            for (n, p) in r.left.iter().chain(&r.right).enumerate() {
                let want = if n < 6 { team[n] } else { foes[n - 6] };
                let got = p.hero.map(label);
                println!("   {want}: {got:?} souls {:?} (real {}) {}", p.souls, souls[n], if p.me { "ME" } else { "" });
                if got.is_some_and(|g| g != want) { wrong.push(format!("{set} {want}")); }
                if p.souls.is_some_and(|s| (s - souls[n] as f32).abs() > 0.15) { wrong.push(format!("{set} {want} souls {:?}", p.souls)); }
                if p.me != (n == 5) { wrong.push(format!("{set} me {n}")); }
                if p.dead != (set == "b" && [2, 3, 9].contains(&n)) { wrong.push(format!("{set} dead {n}")); }
            }
            if r.enemy != Some("right") { wrong.push(format!("{set} side")); }
            if r.shop != (set == "b") { wrong.push(format!("{set} shop")); }
            let t = std::time::Instant::now();
            for _ in 0..20 { eyes.souls_left(&bar); }
            let souls = t.elapsed() / 20;
            let t = std::time::Instant::now();
            let mut only = Reading::default();
            eyes.look_at_bar(&bar, &mut only);
            println!("   only souls {souls:?}, only the item bar {:?}", t.elapsed());
            if (only.purse, &only.items, only.shop) != (r.purse, &r.items, r.shop) || eyes.souls_left(&bar) != r.purse { wrong.push(format!("{set} item bar alone reads something else")); }
            println!("   free {} purse {:?} maybe {}", r.free, r.purse, r.maybe.len());
            let want = [(Some(616), 7), (None, 5), (Some(1839), 5), (Some(2649), 2)][(set.as_bytes()[0] - b'a') as usize];
            if r.purse != want.0 { wrong.push(format!("{set} purse {:?}", r.purse)); }
            if r.free != want.1 { wrong.push(format!("{set} free {}", r.free)); }
            if r.locked != 3 { wrong.push(format!("{set} locked {}", r.locked)); }
            let got: Vec<String> = r.items.iter().map(|i| label(*i)).collect();
            for i in &got { if !items.contains(&i.as_str()) { wrong.push(format!("{set} wrongly sees {i}")); } }
            for i in items { if !got.contains(&i.to_string()) { wrong.push(format!("{set} misses {i}")); } }
        }
        let shop = eyes.look(&{ let mut t = Img { w: 1720, h: 176, px: vec![[40.0; 3]; 1720 * 176] }; paste(&mut t, &png("b_shop_top"), 987); t }, &bar("b_items_shop"));
        if !shop.left.is_empty() { wrong.push("players seen while the shop covers them".into()); }
        assert!(wrong.is_empty(), "{wrong:#?}");
    }

    /// While you are dead and watch a teammate, a band in the colour of the team pushes the top bar down. The mark is then on that teammate.
    #[test]
    fn reads_the_top_bar_below_the_band() {
        let Some(citadel) = crate::game_fonts::citadel() else { return };
        let (h, i) = names();
        let eyes = Eyes::open(&citadel, &h, &i).unwrap();
        let bar = Img { w: 528, h: 340, px: vec![[20.0; 3]; 528 * 340] };
        let mut wrong = Vec::new();
        for set in ["a", "c", "d"] {
            if !Path::new(&format!("tests/pictures/{set}_team.png")).exists() { continue; }
            let mut top = Img { w: 1720, h: 176, px: vec![[40.0; 3]; 1720 * 176] };
            paste(&mut top, &png(&format!("{set}_team")), 2);
            paste(&mut top, &png(&format!("{set}_enemy")), 987);
            for colour in [[213.0, 136.0, 13.0], [78.0, 120.0, 196.0]] {
                let mut px = vec![colour; 1720 * 11];
                px.extend(&top.px[..1720 * 165]);
                let low = Img { w: 1720, h: 176, px };
                for h in [176, 132] { // the bar of a screen 1440 and 1080 high
                    let (r, plain) = (eyes.look(&low.resized(1720 * h / 176, h), &bar), eyes.look(&top.resized(1720 * h / 176, h), &bar));
                    let seen = |r: &Reading| r.left.iter().chain(&r.right).map(|p| (p.hero.map(label), p.dead)).collect::<Vec<_>>();
                    if seen(&r) != seen(&plain) || r.enemy != plain.enemy { wrong.push(format!("{set} {h} {:?} {:?}", seen(&r), r.enemy)); }
                    for (n, (a, b)) in r.left.iter().chain(&r.right).zip(plain.left.iter().chain(&plain.right)).enumerate() {
                        if a.souls != b.souls { wrong.push(format!("{set} {h} souls {n}: {:?}, was {:?}", a.souls, b.souls)); }
                        if a.me { wrong.push(format!("{set} {h} me {n}")); }
                    }
                }
            }
        }
        assert!(wrong.is_empty(), "{wrong:#?}");
    }

    /// Skipping numbers that cannot win must give the same answer as comparing all of them, on numbers drawn a bit off, faded and noisy.
    #[test]
    fn skipping_numbers_changes_nothing() {
        let Some(citadel) = crate::game_fonts::citadel() else { return };
        let (h, i) = names();
        let numbers = Eyes::open(&citadel, &h, &i).unwrap().numbers;
        for (n, (_, t)) in numbers.all.iter().enumerate() {
            for noise in [0.0, 0.03, 0.12] {
                let rough = |i: usize| ((i * 31 + n * 977) as u32).wrapping_mul(2654435761) as f32 / u32::MAX as f32 - 0.5;
                let mut win: Vec<f32> = (0..t.len()).map(|i| t[(i + n % 3) % t.len()] * if n % 2 == 0 { 1.0 } else { -1.0 } + rough(i) * noise).collect();
                if !normalise(&mut win) { continue; }
                let (mut quick, mut plain) = ((0.0, 0.7), (0.0, 0.7));
                numbers.best(&win, &mut quick);
                for (value, t) in &numbers.all { let s = dot(&win, t).abs(); if s > plain.1 { plain = (*value, s); } }
                assert_eq!(quick, plain, "number {n} noise {noise}");
            }
        }
    }

    /// The fast way of comparing gives the same number as the plain one, also when a picture sticks out at the top or the bottom.
    #[test]
    fn quick_compares_like_plain() {
        let wave = |x: usize, y: usize, k: f32| { let v = 120.0 + 90.0 * (x as f32 / (3.0 + k)).sin() * (y as f32 / 5.0 + k).cos(); [v, 255.0 - v, v * 0.6 + 20.0] };
        let im = Img { w: 120, h: 90, px: (0..120 * 90).map(|i| wave(i % 120, i / 120, 1.0)).collect() };
        let points = (0..46 * 60).map(|i| (i % 46, i / 46)).filter(|(x, y)| (x * 7 + y * 3) % 11 > 1).map(|(x, y)| (x, y, wave(x + 4, y + 2, 1.3))).collect();
        let t = Template::laid_out(1, 46, 60, points);
        for (x, y, bottom) in [(5, 6, usize::MAX), (0, -3, 57), (74, 40, usize::MAX), (30, 1, 63), (-2, 5, 90), (80, 5, 90), (10, 88, 90)] {
            let plain = t.score(&im, x, y, bottom);
            let quick = Patch::cut(&im, x, y, 46, 64).map_or(plain, |p| t.quick(&im, &p, bottom));
            assert!((plain - quick).abs() < 1e-3, "{x} {y}: {plain} {quick}");
        }
    }
}
