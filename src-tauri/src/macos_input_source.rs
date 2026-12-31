/// Switch the keyboard to the user's most recently used ASCII-capable input source.
/// Asking the OS for "the current ASCII-capable source" instead of hard-coding an ID keeps
/// this working for ABC, US, Dvorak, or the Roman mode of any Japanese IME.
/// Must be called on the main thread: Text Input Sources asserts it and aborts otherwise.
/// (IDを固定せずOSに問い合わせることで、ABC・US・各種日本語IMEの英字モードのどれでも動くようにする。
///  TIS APIはメインスレッド以外で呼ぶとプロセスごと落ちるため、必ずメインスレッドで呼ぶこと)
#[cfg(target_os = "macos")]
pub fn select_ascii_input_source() -> Result<(), String> {
    use std::ffi::c_void;

    // Declared by hand because no crate in the dependency tree binds HIToolbox, and three
    // functions do not justify adding one
    // (HIToolboxのバインディングを持つ依存がなく、関数3つのためにクレートを増やさない)
    #[link(name = "Carbon", kind = "framework")]
    extern "C" {
        fn TISCopyCurrentASCIICapableKeyboardInputSource() -> *mut c_void;
        fn TISSelectInputSource(source: *mut c_void) -> i32;
    }
    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFRelease(cf: *const c_void);
    }

    // SAFETY: the Copy function returns a +1 reference (or null), which is checked before use
    // and released exactly once after its last use
    // (Copy関数は所有権付き参照かNULLを返すため、NULL確認後に使い、最後に一度だけ解放する)
    let status = unsafe {
        let source = TISCopyCurrentASCIICapableKeyboardInputSource();
        if source.is_null() {
            return Err("no ASCII-capable input source available".into());
        }
        let status = TISSelectInputSource(source);
        CFRelease(source);
        status
    };

    if status == 0 {
        Ok(())
    } else {
        Err(format!("TISSelectInputSource failed: OSStatus {status}"))
    }
}

// Succeeds silently because the switch is a convenience; other platforms simply keep
// whatever input mode the user had
// (切り替えは補助機能なので、他OSではエラーにせず現在の入力モードのままにする)
#[cfg(not(target_os = "macos"))]
pub fn select_ascii_input_source() -> Result<(), String> {
    Ok(())
}
