//! Copies parts of the screen with Windows' Desktop Duplication. An ordinary copy (BitBlt) can stay black, or show the old desktop,
//! while a game has the whole screen for itself (exclusive fullscreen). This asks the graphics card for the picture that is really shown.
use crate::see::Img;
use std::time::{Duration, Instant};
use windows::{core::{Error, Interface, Result}, Win32::{
    Foundation::{E_FAIL, HMODULE},
    Graphics::{Direct3D::D3D_DRIVER_TYPE_UNKNOWN, Direct3D11::*, Dxgi::{Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_MODE_ROTATION_ROTATE90}, *}, Gdi::HMONITOR},
}};

const PATIENCE: Duration = Duration::from_millis(300); // a running game shows a new picture many times in this time

/// x, y, width and height on the desktop.
pub type Area = (i32, i32, i32, i32);

pub struct Duplicate { device: ID3D11Device, context: ID3D11DeviceContext, screen: IDXGIOutputDuplication, monitor: HMONITOR, corner: (i32, i32), fresh: bool }

/// Gives the frame back, whatever happens: a frame that is kept would stop the next ones.
struct Frame<'a>(&'a IDXGIOutputDuplication);
impl Drop for Frame<'_> { fn drop(&mut self) { unsafe { let _ = self.0.ReleaseFrame(); } } }

fn problem(text: &str) -> Error { Error::new(E_FAIL, text) }

impl Duplicate {
    /// Only the graphics card this monitor is connected to can copy it.
    pub fn open(monitor: HMONITOR) -> Result<Duplicate> {
        unsafe {
            let factory: IDXGIFactory1 = CreateDXGIFactory1()?;
            let adapters = (0..).map_while(|i| factory.EnumAdapters1(i).ok());
            let (adapter, output, desc) = adapters.flat_map(|a| (0..).map_while(move |i| a.EnumOutputs(i).ok().map(|o| (a.clone(), o))))
                .find_map(|(a, o)| o.GetDesc().ok().filter(|d| d.Monitor == monitor).map(|d| (a, o, d))).ok_or_else(|| problem("no graphics card has this monitor"))?;
            // Then the picture itself is turned too.
            if desc.Rotation.0 >= DXGI_MODE_ROTATION_ROTATE90.0 { return Err(problem("the monitor is turned")); }
            let (mut device, mut context) = (None, None);
            D3D11CreateDevice(&adapter, D3D_DRIVER_TYPE_UNKNOWN, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT, None, D3D11_SDK_VERSION, Some(&mut device), None, Some(&mut context))?;
            let (device, context) = device.zip(context).ok_or_else(|| problem("no graphics device"))?;
            let screen = output.cast::<IDXGIOutput1>()?.DuplicateOutput(&device)?;
            Ok(Duplicate { device, context, screen, monitor, corner: (desc.DesktopCoordinates.left, desc.DesktopCoordinates.top), fresh: true })
        }
    }

    pub fn shows(&self, monitor: HMONITOR) -> bool { self.monitor == monitor }

    /// All areas from one and the same frame.
    pub fn take(&mut self, areas: &[Area]) -> Result<Vec<Img>> {
        let start = Instant::now();
        loop {
            if start.elapsed() > PATIENCE { return Err(DXGI_ERROR_WAIT_TIMEOUT.into()); }
            let (mut info, mut picture) = (DXGI_OUTDUPL_FRAME_INFO::default(), None);
            match unsafe { self.screen.AcquireNextFrame(100, &mut info, &mut picture) } {
                Err(e) if e.code() == DXGI_ERROR_WAIT_TIMEOUT => continue,
                other => other?,
            }
            let frame = Frame(&self.screen);
            // The first frames can be blank until the screen is drawn once. Later, 0 only means that the mouse moved.
            if self.fresh && info.LastPresentTime == 0 { continue; }
            self.fresh = false;
            let picture: ID3D11Texture2D = picture.ok_or_else(|| problem("a frame without a picture"))?.cast()?;
            let copies = areas.iter().map(|a| self.copy(&picture, *a)).collect::<Result<Vec<_>>>()?;
            drop(frame); // before waiting for the graphics card, so the game is not held up
            return copies.iter().zip(areas).map(|(c, a)| self.read(c, a.2 as usize, a.3 as usize)).collect();
        }
    }

    /// Copies one area to a texture the processor can read.
    fn copy(&self, picture: &ID3D11Texture2D, (x, y, w, h): Area) -> Result<ID3D11Texture2D> {
        unsafe {
            let mut desc = D3D11_TEXTURE2D_DESC::default();
            picture.GetDesc(&mut desc);
            let (x, y) = (x - self.corner.0, y - self.corner.1);
            if desc.Format != DXGI_FORMAT_B8G8R8A8_UNORM { return Err(problem("unknown colour format")); }
            if x < 0 || y < 0 || w < 1 || h < 1 || (x + w) as u32 > desc.Width || (y + h) as u32 > desc.Height { return Err(problem("the game is partly outside the monitor")); }
            (desc.Width, desc.Height, desc.MipLevels, desc.ArraySize) = (w as u32, h as u32, 1, 1);
            (desc.Usage, desc.BindFlags, desc.CPUAccessFlags, desc.MiscFlags) = (D3D11_USAGE_STAGING, 0, D3D11_CPU_ACCESS_READ.0 as u32, 0);
            let mut copy = None;
            self.device.CreateTexture2D(&desc, None, Some(&mut copy))?;
            let copy = copy.ok_or_else(|| problem("no room for the copy"))?;
            let part = D3D11_BOX { left: x as u32, top: y as u32, front: 0, right: (x + w) as u32, bottom: (y + h) as u32, back: 1 };
            self.context.CopySubresourceRegion(&copy, 0, 0, 0, 0, picture, 0, Some(&part));
            Ok(copy)
        }
    }

    fn read(&self, copy: &ID3D11Texture2D, w: usize, h: usize) -> Result<Img> {
        unsafe {
            let mut m = D3D11_MAPPED_SUBRESOURCE::default();
            self.context.Map(copy, 0, D3D11_MAP_READ, 0, Some(&mut m))?;
            // Rows can be longer than the picture. The last one may stop where the picture stops.
            let row = |y: usize| std::slice::from_raw_parts((m.pData as *const u8).add(y * m.RowPitch as usize), w * 4);
            let mut px = Vec::with_capacity(w * h); // all room at once: growing step by step takes longer than the copying
            for y in 0..h { px.extend(row(y).chunks_exact(4).map(|p| [p[2] as f32, p[1] as f32, p[0] as f32])); }
            self.context.Unmap(copy, 0);
            Ok(Img { w, h, px })
        }
    }
}
