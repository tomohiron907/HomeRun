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
