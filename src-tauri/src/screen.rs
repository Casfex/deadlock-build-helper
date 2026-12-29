//! Copies small areas of the screen, and only while Deadlock is the window in front.
//! These are screenshots: the game's memory, files and input are never touched.
use crate::{duplicate::{Area, Duplicate}, report, see::{Img, BAR, TOP}};
use std::time::{Duration, Instant};
use windows::Win32::Graphics::{Dxgi::{DXGI_ERROR_ACCESS_LOST, DXGI_ERROR_WAIT_TIMEOUT}, Gdi::HMONITOR};
use windows_sys::Win32::{
    Foundation::{CloseHandle, HWND, POINT, RECT},
    Graphics::Gdi::*,
    System::Threading::{GetCurrentThread, OpenProcess, QueryFullProcessImageNameW, SetThreadPriority, PROCESS_QUERY_LIMITED_INFORMATION, THREAD_PRIORITY_IDLE},
    UI::Shell::{SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN},
    UI::WindowsAndMessaging::{GetClientRect, GetForegroundWindow, GetWindowThreadProcessId, IsIconic},
};

const AGAIN: Duration = Duration::from_secs(5); // after a failure, before it tries the graphics card again

/// Lets this thread run only when the processor has nothing better to do, so the game always goes first.
pub fn give_way_to_the_game() {
    unsafe { SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_IDLE); }
}

/// Takes the pictures. In exclusive fullscreen it keeps the screen copier open between two looks.
#[derive(Default)]
pub struct Camera { screen: Option<Duplicate>, failed: Option<Instant> }

impl Camera {
    /// The top bar, your item bar, the place of the damage report at the right edge, and how they were copied. None when Deadlock is not in front.
    /// All at once: every copy waits for the graphics card, 25 ms or more during a match.
    pub fn grab(&mut self) -> Option<(Img, Img, Img, &'static str)> {
        let (win, x, y, w, h) = self.game_area()?;
        let ((tw, th), (bw, bh), (rw, rh)) = (size(TOP, h), size(BAR, h), size(report::AREA, h));
        if tw > w || h < 600 { return None; }
        let report = (x + w - rw, y + size((0.0, report::FROM_TOP), h).1, rw, rh);
        let (pictures, how) = self.shoot(win, &[(x + (w - tw) / 2, y, tw, th), (x, y + h - bh, bw, bh), report])?;
        let [top, bar, report] = <[Img; 3]>::try_from(pictures).ok()?;
        Some((top, bar, report, how))
    }

    /// Only the bottom left corner, with your souls and items.
    pub fn grab_bar(&mut self) -> Option<Img> {
        let (win, x, y, _, h) = self.game_area()?;
        let (bw, bh) = size(BAR, h);
        if h < 600 { return None; }
        self.shoot(win, &[(x, y + h - bh, bw, bh)])?.0.pop()
    }

    fn game_area(&mut self) -> Option<(HWND, i32, i32, i32, i32)> {
        let area = game_area();
        if area.is_none() { *self = Camera::default(); } // lets go of the screen while you do something else
        area
    }

    /// The ordinary way ("gdi"), or the picture the graphics card really shows ("dxgi") when a game has the whole screen for itself.
    fn shoot(&mut self, win: HWND, areas: &[Area]) -> Option<(Vec<Img>, &'static str)> {
        let ordinary = || areas.iter().map(|a| copy(*a)).collect::<Option<Vec<_>>>();
        let first = if is_exclusive() { None } else { ordinary() };
        if first.as_ref().is_some_and(|p| !p.iter().all(is_black)) {
            self.screen = None;
            return first.map(|p| (p, "gdi"));
        }
        if let Some(p) = self.duplicate(win, areas) { return Some((p, "dxgi")); }
        first.or_else(ordinary).map(|p| (p, "gdi"))
    }

    fn duplicate(&mut self, win: HWND, areas: &[Area]) -> Option<Vec<Img>> {
        if self.failed.is_some_and(|t| t.elapsed() < AGAIN) { return None; }
        let monitor = HMONITOR(unsafe { MonitorFromWindow(win, MONITOR_DEFAULTTONEAREST) });
        // Windows ends the copying when the screen changes, for example at alt-tab. Then open it once more.
        for _ in 0..2 {
            let kept = self.screen.take().filter(|s| s.shows(monitor));
            let Ok(mut screen) = kept.map_or_else(|| Duplicate::open(monitor), Ok) else { break };
            match screen.take(areas) {
                Ok(p) => { self.screen = Some(screen); self.failed = None; return Some(p); }
                Err(e) if e.code() == DXGI_ERROR_ACCESS_LOST => {}
                // Nothing moved, for example while the game loads. The copier is fine: opening another takes a third of a second.
                Err(e) if e.code() == DXGI_ERROR_WAIT_TIMEOUT => { self.screen = Some(screen); return None; }
                Err(_) => break,
            }
        }
        self.failed = Some(Instant::now());
        None
    }
}

/// An area for a picture of 1440 high, in the size of this screen.
fn size(s: (f32, f32), h: i32) -> (i32, i32) {
    let k = h as f32 / 1440.0;
    ((s.0 * k).round() as i32, (s.1 * k).round() as i32)
}

/// Does a game have the whole screen for itself?
fn is_exclusive() -> bool {
    let mut state = 0;
    unsafe { SHQueryUserNotificationState(&mut state) == 0 && state == QUNS_RUNNING_D3D_FULL_SCREEN }
}

fn is_black(im: &Img) -> bool { im.px.iter().all(|p| p.iter().all(|v| *v < 4.0)) }

fn game_area() -> Option<(HWND, i32, i32, i32, i32)> {
    unsafe {
        let win = GetForegroundWindow();
        if win.is_null() || IsIconic(win) != 0 || !is_deadlock(win) { return None; }
        let mut r: RECT = std::mem::zeroed();
        let mut p = POINT { x: 0, y: 0 };
        if GetClientRect(win, &mut r) == 0 || ClientToScreen(win, &mut p) == 0 { return None; }
        Some((win, p.x, p.y, r.right, r.bottom))
    }
}

unsafe fn is_deadlock(win: HWND) -> bool {
    let mut pid = 0;
    GetWindowThreadProcessId(win, &mut pid);
    let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid); // only allows asking the program's name
    if process.is_null() { return false; }
    let mut name = [0u16; 1024];
    let mut len = name.len() as u32;
    let ok = QueryFullProcessImageNameW(process, 0, name.as_mut_ptr(), &mut len);
    CloseHandle(process);
    ok != 0 && String::from_utf16_lossy(&name[..len as usize]).to_lowercase().ends_with("\\deadlock.exe")
}

fn copy((x, y, w, h): Area) -> Option<Img> {
    unsafe {
        let screen = GetDC(std::ptr::null_mut());
        if screen.is_null() { return None; }
        let memory = CreateCompatibleDC(screen);
        let bitmap = CreateCompatibleBitmap(screen, w, h);
        let before = SelectObject(memory, bitmap);
        let copied = BitBlt(memory, 0, 0, w, h, screen, x, y, SRCCOPY);
        SelectObject(memory, before);
        let mut info: BITMAPINFO = std::mem::zeroed();
        info.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32,
            biCompression: BI_RGB, ..std::mem::zeroed()
        };
        let mut px = vec![0u8; (w * h * 4) as usize];
        let lines = GetDIBits(memory, bitmap, 0, h as u32, px.as_mut_ptr().cast(), &mut info, DIB_RGB_COLORS);
        DeleteObject(bitmap);
        DeleteDC(memory);
        ReleaseDC(std::ptr::null_mut(), screen);
        if copied == 0 || lines != h { return None; }
        px.chunks_exact_mut(4).for_each(|p| p.swap(0, 2));
        Some(Img::from_rgb(w as usize, h as usize, &px, 4))
    }
}

/// Shows a window of its own with four colours and copies it both ways. It takes over the screen, so it only runs when you ask for it:
/// cargo test --release -- --ignored --nocapture
#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{atomic::{AtomicBool, Ordering}, mpsc, Arc};
    use windows::{core::{w, Result}, Win32::{
        Foundation::HMODULE,
        Graphics::{Direct3D::*, Direct3D11::*, Dxgi::{Common::*, *}},
        UI::WindowsAndMessaging::{CreateWindowExW, DestroyWindow, DispatchMessageW, GetSystemMetrics, PeekMessageW, SetForegroundWindow, MSG, PM_REMOVE, SM_CXSCREEN, SM_CYSCREEN, WS_EX_TOPMOST, WS_POPUP, WS_VISIBLE},
    }};

    const COLOURS: [[u8; 3]; 4] = [[200, 40, 40], [40, 200, 40], [40, 40, 200], [200, 200, 40]]; // top left, top right, bottom left, bottom right
    type Started = std::result::Result<(isize, i32, i32), String>;

    /// A small game: draws the four colours again and again until `stop`.
    fn play(exclusive: bool, ready: &mpsc::Sender<Started>, stop: &AtomicBool) -> Result<()> {
        unsafe {
            let (w, h) = (GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN));
            let win = CreateWindowExW(WS_EX_TOPMOST, w!("STATIC"), w!("capture test"), WS_POPUP | WS_VISIBLE, 0, 0, w, h, None, None, None, None)?;
            let _ = SetForegroundWindow(win);
            let desc = DXGI_SWAP_CHAIN_DESC {
                BufferDesc: DXGI_MODE_DESC { Width: w as u32, Height: h as u32, Format: DXGI_FORMAT_B8G8R8A8_UNORM, ..Default::default() },
                SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, BufferUsage: DXGI_USAGE_RENDER_TARGET_OUTPUT, BufferCount: 2, OutputWindow: win, Windowed: true.into(),
                SwapEffect: DXGI_SWAP_EFFECT_DISCARD, Flags: DXGI_SWAP_CHAIN_FLAG_ALLOW_MODE_SWITCH.0 as u32,
            };
            let (mut chain, mut context) = (None, None);
            let mut open = |kind| D3D11CreateDeviceAndSwapChain(None, kind, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT, None, D3D11_SDK_VERSION, Some(&desc), Some(&mut chain), None, None, Some(&mut context));
            open(D3D_DRIVER_TYPE_HARDWARE).or_else(|_| open(D3D_DRIVER_TYPE_WARP))?;
            let (chain, context): (IDXGISwapChain, ID3D11DeviceContext) = (chain.unwrap(), context.unwrap());
            if exclusive {
                chain.SetFullscreenState(true, None)?;
                chain.ResizeBuffers(0, w as u32, h as u32, DXGI_FORMAT_UNKNOWN, DXGI_SWAP_CHAIN_FLAG_ALLOW_MODE_SWITCH)?;
            }
            let pixels: Vec<u8> = (0..w * h).flat_map(|i| { let c = COLOURS[usize::from(i % w >= w / 2) + 2 * usize::from(i / w >= h / 2)]; [c[2], c[1], c[0], 255] }).collect();
            let mut shown = 0;
            while !stop.load(Ordering::SeqCst) {
                let mut m = MSG::default();
                while PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() { DispatchMessageW(&m); }
                context.UpdateSubresource(&chain.GetBuffer::<ID3D11Texture2D>(0)?, 0, None, pixels.as_ptr().cast(), w as u32 * 4, 0);
                chain.Present(1, DXGI_PRESENT(0)).ok()?;
                std::thread::sleep(Duration::from_millis(10));
                shown += 1;
                if shown == 60 {
                    let mut full = Default::default();
                    if exclusive { chain.GetFullscreenState(Some(&mut full), None)?; }
                    let _ = ready.send(if exclusive && !full.as_bool() { Err("Windows took the window out of fullscreen".into()) } else { Ok((win.0 as isize, w, h)) });
                }
            }
            if exclusive { let _ = chain.SetFullscreenState(false, None); }
            let _ = DestroyWindow(win);
            Ok(())
        }
    }

    /// Do the pictures show the colours of the corners they were taken from?
    fn right(pictures: &[Img]) -> bool {
        pictures.iter().zip(COLOURS).all(|(im, c)| im.px.iter().all(|p| p.iter().zip(c).all(|(a, b)| (a - b as f32).abs() < 12.0)))
    }

    /// Says what works, or why it could not be tested. Fails when a copy was made but shows something else.
    fn check(exclusive: bool) {
        let name = if exclusive { "exclusive fullscreen" } else { "borderless" };
        let (tell, ready) = mpsc::channel();
        let stop = Arc::new(AtomicBool::new(false));
        let game = std::thread::spawn({ let stop = stop.clone(); move || if let Err(e) = play(exclusive, &tell, &stop) { let _ = tell.send(Err(e.to_string())); } });
        let started = ready.recv_timeout(Duration::from_secs(20)).unwrap_or_else(|_| Err("no picture within 20 seconds".into()));
        let (win, w, h) = match started {
            Ok(x) => x,
            Err(why) => { println!("SKIPPED {name}: {why}"); stop.store(true, Ordering::SeqCst); let _ = game.join(); return; }
        };
        let win = win as HWND;
        let areas = [(20, 20, 90, 60), (w - 110, 20, 90, 60), (20, h - 80, 90, 60), (w - 110, h - 80, 90, 60)];
        let ordinary = areas.iter().map(|a| copy(*a)).collect::<Option<Vec<_>>>();
        let mut camera = Camera::default();
        let app = camera.shoot(win, &areas);
        camera.screen = None; // so that only one copier is open at a time
        let monitor = HMONITOR(unsafe { MonitorFromWindow(win, MONITOR_DEFAULTTONEAREST) });
        let direct = Duplicate::open(monitor).and_then(|mut d| { d.take(&areas)?; d.take(&areas) });
        let alone = is_exclusive();
        stop.store(true, Ordering::SeqCst);
        let _ = game.join();
        // Everything is printed first, so that a failure below does not hide the other results.
        let gdi = ordinary.is_some_and(|p| right(&p));
        println!("{name}: Windows calls it exclusive: {alone}. Ordinary copy (gdi): {}", if gdi { "ok" } else { "does NOT show the game" });
        match &direct {
            Ok(p) => println!("{name}: dxgi: {}", if right(p) { "ok" } else { "WRONG PICTURE" }),
            Err(e) => println!("SKIPPED {name}, dxgi: not possible here: {e}"),
        }
        println!("{name}: the app itself used {}", app.as_ref().map_or("nothing", |b| b.1));
        if !exclusive { assert!(gdi, "the ordinary copy must work in borderless"); }
        if let Ok(p) = &direct {
            assert!(right(p), "dxgi copied something else");
            assert!(app.is_some_and(|b| right(&b.0) && (b.1 == "dxgi" || !alone)), "the app chose the wrong way");
        }
    }

    #[test]
    #[ignore = "takes over the screen"]
    fn copies_a_real_window() { check(false); check(true); }

    #[test]
    fn a_black_picture_is_no_picture() {
        let im = |v: f32| Img { w: 2, h: 1, px: vec![[0.0; 3], [0.0, v, 0.0]] };
        assert!(is_black(&im(2.0)) && !is_black(&im(30.0)));
        assert_eq!(size(TOP, 1080), (1290, 132));
    }
}
