// License activation against Polar's customer-portal endpoints.
// (Polar の customer-portal エンドポイントを使ったライセンス認証)
//
// The customer-portal license endpoints are declared `security: None` in Polar's
// OpenAPI spec, so no API token is required and nothing secret ships in the binary.
// (customer-portal 系のエンドポイントは認証不要なので、バイナリにシークレットを埋め込む必要がない)

use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

// Dev builds always talk to the Polar sandbox and release builds to production, so
// the sandbox→production switch can never be forgotten at release time. The
// `polar-sandbox` feature is the one deliberate escape hatch, used to smoke-test a
// real release build (Keychain storage included) without charging a real card.
// (開発ビルドは常にsandbox、リリースビルドは常に本番。polar-sandbox featureのみ例外で、
//  Keychain保存を含む本物のリリースビルドを課金なしで検証するために使う)
#[cfg(any(debug_assertions, feature = "polar-sandbox"))]
const API_BASE: &str = "https://sandbox-api.polar.sh";
#[cfg(not(any(debug_assertions, feature = "polar-sandbox")))]
const API_BASE: &str = "https://api.polar.sh";

// Not a secret — this is a public identifier used by the unauthenticated endpoints
// (シークレットではない。認証不要エンドポイントで使う公開識別子)
#[cfg(any(debug_assertions, feature = "polar-sandbox"))]
const ORGANIZATION_ID: &str = "940bea1f-44c9-4fce-8fdd-98a28390ff2e";
#[cfg(not(any(debug_assertions, feature = "polar-sandbox")))]
const ORGANIZATION_ID: &str = "848ec3d8-dcfe-4932-980d-747935f53228";

// Both forms redirect to the actual checkout page rather than being it, so the URL
// survives Polar moving the checkout UI. Sandbox has no buy.polar.sh host, hence the
// longer /redirect form there.
// (どちらも実際のチェックアウト画面へ転送される形式なのでUI移転に強い。
//  sandboxにはbuy.polar.shが無いため/redirect形式を使う)
#[cfg(any(debug_assertions, feature = "polar-sandbox"))]
const CHECKOUT_URL: &str = "https://sandbox-api.polar.sh/v1/checkout-links/polar_cl_Tek5HHAr4HX6Do7uuQbY3yk7O7Em33s3WSAbq0WECzc/redirect";
#[cfg(not(any(debug_assertions, feature = "polar-sandbox")))]
const CHECKOUT_URL: &str =
    "https://buy.polar.sh/polar_cl_NwWaZDUrgcgh3hjnB1w16hEcPRFr6WL4NOpRR0Q0cnX";

// Keychain survives app deletion, unlike Application Support — otherwise a user could
// reset the trial indefinitely by reinstalling
// (Keychainはアプリを削除しても残る。Application Supportだと再インストールで試用期間が無限にリセットされる)
#[cfg(not(debug_assertions))]
const KEYCHAIN_SERVICE: &str = "jp.co.crosslayer.homerun";
const LICENSE_ACCOUNT: &str = "license";
const TRIAL_ACCOUNT: &str = "trial";

const TRIAL_DAYS: i64 = 14;
const REVALIDATE_INTERVAL_DAYS: i64 = 7;
// Keep working offline for a month before falling back to trial state, so a flaky
// network or a flight never locks a paying customer out
// (ネットワーク不調でも有料ユーザーをロックアウトしないようオフライン猶予を1ヶ月取る)
const OFFLINE_GRACE_DAYS: i64 = 30;
const DAY: i64 = 60 * 60 * 24;

// Polar occasionally stalls instead of refusing a connection; without an explicit cap
// the activation button would spin forever
// (Polar側が応答しない場合に「確認中…」が永久に止まらないよう上限を設ける)
const HTTP_TIMEOUT: Duration = Duration::from_secs(20);
// The Keychain blocks on a system authorisation dialog that can end up behind the
// always-on-top window; bound the wait so the UI reports an error instead of freezing
// (Keychainの許可ダイアログが最前面ウィンドウの背後に隠れると永久に待つため上限を設ける)
const STORE_TIMEOUT: Duration = Duration::from_secs(20);

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn http() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(HTTP_TIMEOUT)
        .build()
        .unwrap_or_default()
}

// spawn_blocking threads cannot be cancelled, but bounding the *wait* means a stuck
// Keychain dialog surfaces as an error instead of wedging the front-end forever
// (spawn_blockingは中断できないが、待ち時間を区切ればUIはエラーとして復帰できる)
async fn blocking<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> T + Send + 'static,
{
    tokio::time::timeout(STORE_TIMEOUT, tokio::task::spawn_blocking(f))
        .await
        .map_err(|_| {
            "The credential store is not responding. Check whether a Keychain permission dialog is hidden behind another window.".to_string()
        })?
        .map_err(|e| e.to_string())
}

#[derive(Serialize, Deserialize, Clone, Debug)]
struct StoredLicense {
    key: String,
    activation_id: String,
    last_validated_at: i64,
    expires_at: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
struct StoredTrial {
    started_at: i64,
}

// ── Secret storage ────────────────────────────────────────────────────────────
//
// Debug builds are ad-hoc signed and get a fresh code signature on every `cargo build`,
// so the ACL the Keychain records at write time never matches on the next launch and
// macOS raises an authorisation dialog for *every single* access. Release builds are
// signed with a stable Developer ID designated requirement, where that never happens.
// (デバッグビルドは毎回コード署名が変わりKeychainのACLが一致しないため、アクセスの度に
//  許可ダイアログが出る。署名が安定しているリリースビルドではこの問題は起きない)

#[cfg(debug_assertions)]
fn dev_store_path(account: &str) -> std::path::PathBuf {
    std::path::PathBuf::from(std::env::var("HOME").unwrap_or_default())
        .join(".config")
        .join("HomeRun")
        .join(format!("dev-{account}.json"))
}

#[cfg(debug_assertions)]
fn read_raw(account: &str) -> Option<String> {
    std::fs::read_to_string(dev_store_path(account)).ok()
}

#[cfg(debug_assertions)]
fn write_raw(account: &str, raw: &str) -> Result<(), String> {
    let path = dev_store_path(account);
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(path, raw).map_err(|e| e.to_string())
}

#[cfg(debug_assertions)]
fn delete_raw(account: &str) -> Result<(), String> {
    match std::fs::remove_file(dev_store_path(account)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(not(debug_assertions))]
fn read_raw(account: &str) -> Option<String> {
    keyring::Entry::new(KEYCHAIN_SERVICE, account)
        .ok()?
        .get_password()
        .ok()
}

#[cfg(not(debug_assertions))]
fn write_raw(account: &str, raw: &str) -> Result<(), String> {
    keyring::Entry::new(KEYCHAIN_SERVICE, account)
        .map_err(|e| e.to_string())?
        .set_password(raw)
        .map_err(|e| e.to_string())
}

#[cfg(not(debug_assertions))]
fn delete_raw(account: &str) -> Result<(), String> {
    let entry = keyring::Entry::new(KEYCHAIN_SERVICE, account).map_err(|e| e.to_string())?;
    match entry.delete_credential() {
        // A missing entry is the desired end state, not a failure
        // (エントリが無いのは望んだ結果なのでエラー扱いしない)
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[derive(Default)]
struct Cache {
    loaded: bool,
    license: Option<StoredLicense>,
    trial: Option<StoredTrial>,
}

// One process-wide cache, so the credential store is read at most once per launch.
// Reading it per call meant up to seven macOS authorisation dialogs on startup, all
// racing each other because the commands run concurrently.
// (プロセス毎に一度だけ読むためのキャッシュ。毎回読むと起動時に許可ダイアログが
//  最大7回並行して出てしまう)
static CACHE: Mutex<Cache> = Mutex::new(Cache {
    loaded: false,
    license: None,
    trial: None,
});

fn with_cache<R>(f: impl FnOnce(&mut Cache) -> R) -> R {
    // The cache holds plain data, so a poisoned lock is safe to recover from
    // (中身はただのデータなのでpoison時もそのまま継続してよい)
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if !cache.loaded {
        cache.license = read_raw(LICENSE_ACCOUNT).and_then(|r| serde_json::from_str(&r).ok());
        cache.trial = read_raw(TRIAL_ACCOUNT).and_then(|r| serde_json::from_str(&r).ok());
        cache.loaded = true;
    }
    f(&mut cache)
}

fn persist_license(cache: &mut Cache, license: StoredLicense) -> Result<(), String> {
    let raw = serde_json::to_string(&license).map_err(|e| e.to_string())?;
    write_raw(LICENSE_ACCOUNT, &raw)?;
    cache.license = Some(license);
    Ok(())
}

// ── Polar API ─────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct ActivationResponse {
    id: String,
}

#[derive(Deserialize)]
struct ValidateResponse {
    status: String,
    expires_at: Option<String>,
}

async fn polar_activate(key: &str, label: &str) -> Result<ActivationResponse, String> {
    let res = http()
        .post(format!(
            "{API_BASE}/v1/customer-portal/license-keys/activate"
        ))
        .json(&serde_json::json!({
            "key": key,
            "organization_id": ORGANIZATION_ID,
            "label": label,
        }))
        .send()
        .await
        .map_err(|e| format!("Could not reach the license server: {e}"))?;

    match res.status().as_u16() {
        200 => res.json().await.map_err(|e| e.to_string()),
        403 => Err("This license key has reached its activation limit.".into()),
        404 => Err("License key not found. Please check what you entered.".into()),
        s => Err(format!(
            "Unexpected response from the license server (HTTP {s})"
        )),
    }
}

async fn polar_validate(key: &str, activation_id: &str) -> Result<ValidateResponse, String> {
    let res = http()
        .post(format!(
            "{API_BASE}/v1/customer-portal/license-keys/validate"
        ))
        .json(&serde_json::json!({
            "key": key,
            "organization_id": ORGANIZATION_ID,
            "activation_id": activation_id,
        }))
        .send()
        .await
        .map_err(|e| format!("Could not reach the license server: {e}"))?;

    match res.status().as_u16() {
        200 => res.json().await.map_err(|e| e.to_string()),
        // A 404 here means the key itself was deleted — treat it the same as revoked
        // (404 はキー自体が削除された場合。revoked と同等に扱う)
        404 => Ok(ValidateResponse {
            status: "revoked".into(),
            expires_at: None,
        }),
        s => Err(format!(
            "Unexpected response from the license server (HTTP {s})"
        )),
    }
}

// ── State ─────────────────────────────────────────────────────────────────────

#[derive(Serialize, Clone, Debug)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum LicenseState {
    Licensed { expires_at: Option<String> },
    Trial { days_left: i64 },
    TrialExpired,
    Revoked,
}

// Purely local evaluation — never hits the network, so startup is never blocked
// (ネットワークを一切叩かないローカル判定。起動時のブロックを避けるため)
fn evaluate_local() -> LicenseState {
    with_cache(|cache| {
        if let Some(lic) = &cache.license {
            if (now() - lic.last_validated_at) / DAY <= OFFLINE_GRACE_DAYS {
                return LicenseState::Licensed {
                    expires_at: lic.expires_at.clone(),
                };
            }
        }

        // First run writes the trial start stamp; later runs read it back
        // (初回起動時に試用開始時刻を書き込み、以降はそれを読む)
        let started_at = match &cache.trial {
            Some(t) => t.started_at,
            None => {
                let t = StoredTrial { started_at: now() };
                if let Ok(raw) = serde_json::to_string(&t) {
                    let _ = write_raw(TRIAL_ACCOUNT, &raw);
                }
                cache.trial = Some(t.clone());
                t.started_at
            }
        };

        let days_left = TRIAL_DAYS - (now() - started_at) / DAY;
        if days_left > 0 {
            LicenseState::Trial { days_left }
        } else {
            LicenseState::TrialExpired
        }
    })
}

// ── Commands ──────────────────────────────────────────────────────────────────

// Opening the checkout in the default browser (rather than a webview) keeps card
// entry inside a window the user already trusts
// (決済はユーザーが信頼している既定ブラウザで開く)
#[tauri::command]
pub fn open_purchase_page() -> Result<(), String> {
    open::that(CHECKOUT_URL).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn license_status() -> Result<LicenseState, String> {
    blocking(evaluate_local).await
}

#[tauri::command]
pub async fn activate_license(key: String) -> Result<LicenseState, String> {
    let key = key.trim().to_string();
    if key.is_empty() {
        return Err("Please enter a license key.".into());
    }

    // The device name becomes the activation label so users can tell their Macs
    // apart in the Polar customer portal
    // (Polarのポータル上でどのMacか判別できるようデバイス名をラベルにする)
    let label = whoami::devicename().unwrap_or_else(|_| "Mac".to_string());

    let activation = polar_activate(&key, &label).await?;
    let validated = polar_validate(&key, &activation.id).await?;
    if validated.status != "granted" {
        return Err("This license key has been revoked.".into());
    }

    let record = StoredLicense {
        key,
        activation_id: activation.id,
        last_validated_at: now(),
        expires_at: validated.expires_at.clone(),
    };
    blocking(move || with_cache(|cache| persist_license(cache, record))).await??;

    Ok(LicenseState::Licensed {
        expires_at: validated.expires_at,
    })
}

#[tauri::command]
pub async fn revalidate_license() -> Result<LicenseState, String> {
    let stored = blocking(|| with_cache(|cache| cache.license.clone())).await?;
    let Some(lic) = stored else {
        return license_status().await;
    };

    if (now() - lic.last_validated_at) / DAY < REVALIDATE_INTERVAL_DAYS {
        return Ok(LicenseState::Licensed {
            expires_at: lic.expires_at,
        });
    }

    // Bind the result first so the borrow of `lic` ends before the arms move it
    // (matchのscrutinee内で借用したままだとアーム内でmoveできないため一度束縛する)
    let result = polar_validate(&lic.key, &lic.activation_id).await;
    match result {
        Ok(v) if v.status == "granted" => {
            let record = StoredLicense {
                last_validated_at: now(),
                expires_at: v.expires_at.clone(),
                ..lic
            };
            let _ = blocking(move || with_cache(|cache| persist_license(cache, record))).await;
            Ok(LicenseState::Licensed {
                expires_at: v.expires_at,
            })
        }
        // Refunds and chargebacks flip the key to revoked/disabled on Polar's side
        // (返金・チャージバック時にPolar側がrevoked/disabledに変える)
        Ok(_) => {
            let _ = blocking(|| {
                with_cache(|cache| {
                    cache.license = None;
                    delete_raw(LICENSE_ACCOUNT)
                })
            })
            .await;
            Ok(LicenseState::Revoked)
        }
        // Network failure must not revoke a paying customer — keep the local verdict
        // (通信失敗で有料ユーザーを失効させない。ローカル判定を維持する)
        Err(_) => Ok(LicenseState::Licensed {
            expires_at: lic.expires_at,
        }),
    }
}

#[tauri::command]
pub async fn deactivate_license() -> Result<LicenseState, String> {
    let stored = blocking(|| with_cache(|cache| cache.license.clone())).await?;
    let Some(lic) = stored else {
        return license_status().await;
    };

    // Best-effort: even if Polar is unreachable, the local record is still removed so
    // the user isn't stuck on a Mac they wanted to release
    // (Polarに到達できなくてもローカル記録は消す。解除できず詰むのを防ぐ)
    let _ = http()
        .post(format!(
            "{API_BASE}/v1/customer-portal/license-keys/deactivate"
        ))
        .json(&serde_json::json!({
            "key": lic.key,
            "organization_id": ORGANIZATION_ID,
            "activation_id": lic.activation_id,
        }))
        .send()
        .await;

    blocking(|| {
        with_cache(|cache| {
            cache.license = None;
            delete_raw(LICENSE_ACCOUNT)
        })
    })
    .await??;

    license_status().await
}
