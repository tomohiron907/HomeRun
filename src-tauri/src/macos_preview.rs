/// Generate a thumbnail for the given file path by loading it with NSImage,
/// which handles jpg/png/gif/bmp/tiff/heic/pdf (first page) natively at the OS level.
/// Returns a data:image/png;base64,… string suitable for use as an img src.
/// (NSImageはOSレベルで主要画像フォーマットとPDF1ページ目を読めるため追加クレート不要)
#[cfg(target_os = "macos")]
pub fn thumbnail_for_path(path: &str, max_size: f64) -> Result<String, String> {
    use base64::Engine;
    use objc2::AllocAnyThread;
    use objc2_app_kit::{
        NSBezierPath, NSBitmapImageFileType, NSBitmapImageRep, NSColor, NSCompositingOperation,
        NSDeviceRGBColorSpace, NSGraphicsContext, NSImage,
    };
    use objc2_foundation::{NSDictionary, NSPoint, NSRect, NSSize, NSString};

    // Guard against huge files to prevent OOM before loading into NSImage
    // (NSImageは全ピクセルを展開するため、大容量ファイルは読み込み前にブロックする)
    let file_size = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    if file_size > 50 * 1024 * 1024 {
        return Err("File too large for preview".into());
    }

    // SVG is XML text; return it as a data URL so the browser renders it natively.
    // NSImage does not reliably handle SVG, so we skip it entirely.
    // (NSImageはSVGを扱えないため、ブラウザのネイティブレンダリングにフォールバックする)
    let lower = path.to_lowercase();
    if lower.ends_with(".svg") {
        if file_size > 10 * 1024 * 1024 {
            return Err("SVG file too large for preview".into());
        }
        let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
        let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
        return Ok(format!("data:image/svg+xml;base64,{}", b64));
    }

    let ns_path = NSString::from_str(path);

    // initWithContentsOfFile reads actual pixel data, unlike NSWorkspace::iconForFile
    // which returns a generic type icon regardless of content
    // (iconForFileと異なりファイルの実際の内容を読み込む)
    let image = NSImage::initWithContentsOfFile(NSImage::alloc(), &ns_path)
        .ok_or("NSImage::initWithContentsOfFile returned nil")?;

    let natural_size = image.size();
    let (w, h) = (natural_size.width, natural_size.height);
    if w <= 0.0 || h <= 0.0 {
        return Err("Image has zero dimensions".into());
    }

    // min(1.0) prevents upscaling small images beyond their natural size
    // (小さい画像を拡大しないようにスケールを1.0以下に制限する)
    let scale = (max_size / w).min(max_size / h).min(1.0);
    let target_w = (w * scale).round() as isize;
    let target_h = (h * scale).round() as isize;
    let target_size = NSSize::new(target_w as f64, target_h as f64);

    // Allocate an off-screen RGBA bitmap at target dimensions; passing null lets
    // NSBitmapImageRep manage its own backing store (nullでNSBitmapImageRepに自前のバッファを管理させる)
    let bitmap = unsafe {
        NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
            NSBitmapImageRep::alloc(),
            std::ptr::null_mut(),
            target_w,
            target_h,
            8,
            4,
            true,
            false,
            NSDeviceRGBColorSpace,
            0,
            0,
        )
    }
    .ok_or("Failed to allocate NSBitmapImageRep")?;

    // graphicsContextWithBitmapImageRep: renders to bitmap without a live NSView or display
    // context — the recommended replacement for the deprecated lockFocus/unlockFocus pair
    // (非推奨のlockFocus/unlockFocusに代わり、画面コンテキスト不要なビットマップ描画を使う)
    let ctx = NSGraphicsContext::graphicsContextWithBitmapImageRep(&bitmap)
        .ok_or("Failed to create NSGraphicsContext")?;
    NSGraphicsContext::saveGraphicsState_class();
    NSGraphicsContext::setCurrentContext(Some(&ctx));

    let target_rect = NSRect::new(NSPoint::new(0.0, 0.0), target_size);

    // Fill with opaque white before drawing so PDF pages rendered without an explicit
    // background don't show through as transparent in the UI
    // (明示的な背景色を持たないPDFが透明になるのを防ぐため描画前に白で塗りつぶす)
    NSColor::whiteColor().setFill();
    NSBezierPath::fillRect(target_rect);

    // Zero fromRect means "use the entire source image" per NSImage documentation
    // (fromRectにゼロを渡すことでNSImageのドキュメント通りソース全体を使う)
    let zero_rect = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(0.0, 0.0));
    image.drawInRect_fromRect_operation_fraction(
        target_rect,
        zero_rect,
        NSCompositingOperation::SourceOver,
        1.0,
    );

    NSGraphicsContext::restoreGraphicsState_class();

    let properties = NSDictionary::new();
    let png = unsafe {
        bitmap.representationUsingType_properties(NSBitmapImageFileType::PNG, &properties)
    }
    .ok_or("representationUsingType returned nil")?;

    let b64 = base64::engine::general_purpose::STANDARD.encode(png.to_vec());
    Ok(format!("data:image/png;base64,{}", b64))
}

#[cfg(not(target_os = "macos"))]
pub fn thumbnail_for_path(_path: &str, _max_size: f64) -> Result<String, String> {
    Err("macOS only".into())
}
