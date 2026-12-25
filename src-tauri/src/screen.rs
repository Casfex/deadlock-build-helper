//! Copies small areas of the screen (a third one only while someone in your team is dead), and only while Deadlock is the window in front.
//! This is an ordinary screenshot: the game's memory, files and input are never touched.
use crate::{report, see::{Img, BAR, TOP}};
use windows_sys::Win32::{
    Foundation::{CloseHandle, HWND, POINT, RECT},
    Graphics::Gdi::*,
    System::Threading::{GetCurrentThread, OpenProcess, QueryFullProcessImageNameW, SetThreadPriority, PROCESS_QUERY_LIMITED_INFORMATION, THREAD_PRIORITY_IDLE},
    UI::WindowsAndMessaging::{GetClientRect, GetForegroundWindow, GetWindowThreadProcessId, IsIconic},
};

/// Lets this thread run only when the processor has nothing better to do, so the game always goes first.
pub fn give_way_to_the_game() {
    unsafe { SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_IDLE); }
}

/// None when Deadlock is not in front.
pub fn grab() -> Option<(Img, Img)> {
    let (x, y, w, h) = game_area()?;
    let k = h as f32 / 1440.0;
    let size = |s: (f32, f32)| ((s.0 * k).round() as i32, (s.1 * k).round() as i32);
    let ((tw, th), (bw, bh)) = (size(TOP), size(BAR));
    if tw > w || h < 600 { return None; }
    Some((copy(x + (w - tw) / 2, y, tw, th)?, copy(x, y + h - bh, bw, bh)?))
}

/// Only the bottom left corner, with your souls and items.
pub fn grab_bar() -> Option<Img> {
    let (x, y, _, h) = game_area()?;
    let k = h as f32 / 1440.0;
    let (bw, bh) = ((BAR.0 * k).round() as i32, (BAR.1 * k).round() as i32);
    if h < 600 { return None; }
    copy(x, y + h - bh, bw, bh)
}

/// The damage report at the right edge.
pub fn grab_report() -> Option<Img> {
    let (x, y, w, h) = game_area()?;
    let k = h as f32 / 1440.0;
    let (rw, rh) = ((report::AREA.0 * k).round() as i32, (report::AREA.1 * k).round() as i32);
    if rw > w || h < 600 { return None; }
    copy(x + w - rw, y + (report::FROM_TOP * k).round() as i32, rw, rh)
}

fn game_area() -> Option<(i32, i32, i32, i32)> {
    unsafe {
        let win = GetForegroundWindow();
        if win.is_null() || IsIconic(win) != 0 || !is_deadlock(win) { return None; }
        let mut r: RECT = std::mem::zeroed();
        let mut p = POINT { x: 0, y: 0 };
        if GetClientRect(win, &mut r) == 0 || ClientToScreen(win, &mut p) == 0 { return None; }
        Some((p.x, p.y, r.right, r.bottom))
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

fn copy(x: i32, y: i32, w: i32, h: i32) -> Option<Img> {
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
