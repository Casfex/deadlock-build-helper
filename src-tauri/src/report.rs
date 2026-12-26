//! Reads the damage report Deadlock shows on the right while you are dead: orange bars are gun damage, purple bars spirit.
use crate::see::Img;
use serde::Serialize;

pub const AREA: (f32, f32) = (640.0, 830.0); // against the right edge, for a 2560x1440 picture
pub const FROM_TOP: f32 = 330.0;
const COLOURS: [[f32; 3]; 2] = [[175.0, 115.0, 29.0], [138.0, 85.0, 179.0]]; // from the game's own style file
const SLACK: f32 = 16.0;

/// Total bar length per kind. Only the ratio between the two means something.
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct Damage { pub gun: usize, pub spirit: usize }

fn kind(p: [f32; 3]) -> Option<usize> {
    COLOURS.iter().position(|c| (0..3).all(|i| (p[i] - c[i]).abs() <= SLACK))
}

/// Only the report itself, without the world and names around it.
pub fn panel(area: &Img) -> Img {
    let k = area.w as f32 / AREA.0;
    let (x0, h) = (((172.0 * k) as usize).min(area.w), ((490.0 * k) as usize).min(area.h));
    let px = (0..h).flat_map(|y| (x0..area.w).map(move |x| (x, y))).map(|(x, y)| area.at(x, y)).collect();
    Img { w: area.w - x0, h, px }
}

/// One line of the report: where its bar starts, the middle of its height, and the bar length per kind.
pub struct Bar { pub left: usize, pub mid: usize, pub len: [usize; 2] }

/// The area at the size the other functions here work with.
pub fn scaled(area: &Img) -> Img { area.resized(AREA.0 as usize, AREA.1 as usize) }

#[cfg(test)]
pub fn read(area: &Img) -> Option<Damage> { total(&bars(&scaled(area))) }

pub fn total(bars: &[Bar]) -> Option<Damage> {
    let sum = |k: usize| bars.iter().map(|b| b.len[k]).sum::<usize>();
    let d = Damage { gun: sum(0), spirit: sum(1) };
    (d.gun + d.spirit >= 60).then_some(d)
}

/// The bars of the report, in a picture from `scaled`.
pub fn bars(im: &Img) -> Vec<Bar> {
    let mut bars: Vec<Bar> = Vec::new();
    for left in edges(im) {
        let mut y = 0;
        let mut here = Vec::new();
        while y < im.h {
            let from = y;
            while y < im.h && (left..left + 5).all(|x| kind(im.at(x, y)).is_some()) { y += 1; }
            // A bar is about 45 high and has a plain left end; the name and picture start further in.
            if (30..=60).contains(&(y - from)) {
                let mut best = [0; 2];
                for line in from..y {
                    let mut n = [0; 2];
                    for x in left..im.w { if let Some(k) = kind(im.at(x, line)) { n[k] += 1; } }
                    for k in 0..2 { best[k] = best[k].max(n[k]); }
                }
                here.push(Bar { left, mid: (from + y) / 2, len: best });
            }
            y = y.max(from + 1);
        }
        if here.len() > bars.len() { bars = here; } // all bars of the report start at the same place
    }
    bars
}

/// Columns where many lines change from something else into a bar colour.
fn edges(im: &Img) -> Vec<usize> {
    let mut out: Vec<(usize, usize)> = (1..im.w - 5).map(|x| {
        ((0..im.h).filter(|y| kind(im.at(x, *y)).is_some() && kind(im.at(x - 1, *y)).is_none()).count(), x)
    }).filter(|e| e.0 >= 30).collect();
    out.sort_by(|a, b| b.cmp(a));
    out.truncate(12);
    out.into_iter().map(|e| e.1).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A drawing of the report on a noisy world; there is no real picture of it yet.
    fn draw(w: usize, h: usize, bars: &[(usize, usize)]) -> Img {
        let k = w as f32 / AREA.0;
        let s = |v: usize| (v as f32 * k) as usize;
        let mut im = Img { w, h, px: (0..w * h).map(|i| { let n = (i as u32).wrapping_mul(2654435761) >> 24; [120.0 + n as f32 / 3.0, 80.0 + n as f32 / 4.0, 20.0 + n as f32 / 5.0] }).collect() };
        for y in s(20)..h.min(s(500)) { for x in s(173)..w { im.px[y * w + x] = [30.0, 38.0, 22.0]; } }
        for (row, (gun, spirit)) in bars.iter().enumerate() {
            let top = 130 + row * 51;
            for y in s(top)..s(top + 45) { for x in 0..s(gun + spirit) {
                let name = y > s(top + 12) && y < s(top + 33) && x > s(18) && x % 5 < 2;
                im.px[y * w + s(240) + x] = if name { [230.0; 3] } else { COLOURS[usize::from(x >= s(*gun))] };
            } }
        }
        im
    }

    #[test]
    fn measures_gun_and_spirit() {
        for (w, h) in [(640, 830), (480, 622), (960, 1245)] {
            let d = read(&draw(w, h, &[(280, 0), (0, 140), (60, 60), (0, 20)])).unwrap();
            let share = d.gun as f32 / (d.gun + d.spirit) as f32;
            println!("{w}: {d:?} {share:.2}");
            assert!((share - 340.0 / 560.0).abs() < 0.04, "{w}: {d:?}");
        }
        assert!(read(&draw(640, 830, &[(200, 0)])).is_some_and(|d| d.spirit == 0));
    }

    /// Two reports from a real match (private pictures, so skipped when they are not there).
    #[test]
    fn reads_real_reports() {
        for (name, spirit) in [("report_a", 0.631), ("report_b", 0.855)] {
            let Ok(im) = image::open(format!("tests/pictures/{name}.png")) else { return };
            let im = im.to_rgb8();
            let d = read(&Img::from_rgb(im.width() as usize, im.height() as usize, im.as_raw(), 3)).unwrap();
            let got = d.spirit as f32 / (d.gun + d.spirit) as f32;
            println!("{name}: {d:?} {got:.3} real {spirit}");
            assert!((got - spirit).abs() < 0.04);
        }
        for name in ["no_report_a", "no_report_b", "no_report_c", "no_report_d"] {
            let Ok(im) = image::open(format!("tests/pictures/{name}.png")) else { return };
            let im = im.to_rgb8();
            assert_eq!(read(&Img::from_rgb(im.width() as usize, im.height() as usize, im.as_raw(), 3)), None, "{name}");
        }
    }

    #[test]
    fn sees_nothing_without_a_report() {
        assert_eq!(read(&draw(640, 830, &[])), None);
        for c in [[0.0; 3], [255.0; 3], COLOURS[0], COLOURS[1]] { assert_eq!(read(&Img { w: 640, h: 830, px: vec![c; 640 * 830] }), None); }
    }
}
