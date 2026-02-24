#[cfg(target_os = "macos")]
pub fn icon_for_path(path: &str) -> Result<String, String> {
    use base64::Engine;
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSWorkspace};
    use objc2_foundation::{NSDictionary, NSString};

    let workspace = NSWorkspace::sharedWorkspace();
    let ns_path = NSString::from_str(path);
    let icon = workspace.iconForFile(&ns_path);

    // Fix at 32×32 to keep per-icon PNG size at ~2–4 KB;
    // the default 512×512 TIFF would add ~50 KB per IPC call
    let size = objc2_foundation::NSSize::new(32.0, 32.0);
    icon.setSize(size);

    // TIFF is the only intermediate format that doesn't require a live NSView or display context
    let tiff = icon
        .TIFFRepresentation()
        .ok_or("TIFFRepresentation returned nil")?;

    let bitmap = NSBitmapImageRep::imageRepWithData(&tiff)
        .ok_or("imageRepWithData returned nil")?;
    let properties = NSDictionary::new();
    let png = unsafe {
        bitmap.representationUsingType_properties(NSBitmapImageFileType::PNG, &properties)
    }
    .ok_or("representationUsingType returned nil")?;

    let b64 = base64::engine::general_purpose::STANDARD.encode(png.to_vec());
    Ok(format!("data:image/png;base64,{}", b64))
}

#[cfg(not(target_os = "macos"))]
pub fn icon_for_path(_path: &str) -> Result<String, String> {
    Err("macOS only".into())
}

/// Generate a small drag-preview icon and write it to a temp PNG file.
/// NSImage.setSize() only changes the *logical* display size — TIFFRepresentation
/// still outputs the original pixel dimensions (e.g. 512×512). To produce a truly
/// small PNG we render the source icon directly into an NSBitmapImageRep at the
/// target pixel size via NSGraphicsContext, which is the modern alternative to the
/// deprecated lockFocus/unlockFocus pair.
/// (setSize()は論理サイズのみ変更するため、NSBitmapImageRep+NSGraphicsContextで
/// 目的ピクセルサイズに描画し直してPNGを生成する)
#[cfg(target_os = "macos")]
pub fn drag_icon_for_path(path: &str) -> Result<String, String> {
    use objc2::AllocAnyThread;
    use objc2_app_kit::{
        NSBitmapImageFileType, NSBitmapImageRep, NSCompositingOperation, NSDeviceRGBColorSpace,
        NSGraphicsContext, NSWorkspace,
    };
    use objc2_foundation::{NSDictionary, NSPoint, NSRect, NSSize, NSString};

    let workspace = NSWorkspace::sharedWorkspace();
    let ns_path = NSString::from_str(path);
    let source_icon = workspace.iconForFile(&ns_path);

    let target_size = NSSize::new(64.0, 64.0);

    // Allocate a 64×64 RGBA bitmap; passing null for the plane buffer lets
    // NSBitmapImageRep manage its own backing store (simpler and avoids manual free)
    let bitmap = unsafe {
        NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
            NSBitmapImageRep::alloc(),
            std::ptr::null_mut(),
            64,
            64,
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

    // graphicsContextWithBitmapImageRep: is the recommended replacement for
    // lockFocus/unlockFocus; it targets a specific bitmap without needing a live
    // NSView or display context (ビットマップに直接描画するため画面コンテキスト不要)
    let ctx = NSGraphicsContext::graphicsContextWithBitmapImageRep(&bitmap)
        .ok_or("Failed to create NSGraphicsContext from bitmap")?;
    NSGraphicsContext::saveGraphicsState_class();
    NSGraphicsContext::setCurrentContext(Some(&ctx));

    let target_rect = NSRect::new(NSPoint::new(0.0, 0.0), target_size);
    let zero_rect = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(0.0, 0.0));
    source_icon.drawInRect_fromRect_operation_fraction(
        target_rect,
        zero_rect, // zero rect = use entire source image
        NSCompositingOperation::SourceOver,
        1.0,
    );

    NSGraphicsContext::restoreGraphicsState_class();

    let properties = NSDictionary::new();
    let png = unsafe {
        bitmap.representationUsingType_properties(NSBitmapImageFileType::PNG, &properties)
    }
    .ok_or("representationUsingType returned nil")?;

    let out = std::env::temp_dir().join("homerun_drag_icon.png");
    std::fs::write(&out, png.to_vec()).map_err(|e| e.to_string())?;

    Ok(out.to_string_lossy().into_owned())
}

#[cfg(not(target_os = "macos"))]
pub fn drag_icon_for_path(_path: &str) -> Result<String, String> {
    Err("macOS only".into())
}
