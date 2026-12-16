//! Narrow local protocol shared by the stdio process and the Listven desktop host.
//! No filesystem, SQL, shell or arbitrary Tauri command is exposed to MCP.
use anyhow::{Result, ensure};
use hmac::{Hmac, KeyInit, Mac};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use uuid::Uuid;

pub const MAX_FRAME: usize = 1024 * 1024;
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(
    tag = "name",
    content = "arguments",
    rename_all = "snake_case",
    deny_unknown_fields
)]
pub enum Tool {
    ListNotes {
        #[serde(default)]
        offset: u32,
        #[serde(default = "page")]
        limit: u32,
    },
    SearchNotes {
        query: String,
        #[serde(default)]
        offset: u32,
        #[serde(default = "page")]
        limit: u32,
    },
    ReadNote {
        id: Uuid,
        #[serde(default)]
        offset: u32,
    },
    CreateNote {
        title: String,
        #[serde(default)]
        text: String,
    },
    AppendNote {
        id: Uuid,
        revision: Uuid,
        text: String,
    },
    ReplaceText {
        id: Uuid,
        revision: Uuid,
        old: String,
        new: String,
    },
}
fn page() -> u32 {
    20
}
impl Tool {
    pub fn validate(&self) -> Result<()> {
        let valid = |s: &str, n: usize| !s.trim().is_empty() && s.len() <= n && !s.contains('\0');
        let bounds = |limit: &u32| (1..=50).contains(limit);
        ensure!(
            match self {
                Self::ListNotes { limit, .. } => bounds(limit),
                Self::SearchNotes { query, limit, .. } => valid(query, 1024) && bounds(limit),
                Self::ReadNote { .. } => true,
                Self::CreateNote { title, text } =>
                    valid(title, 640)
                        && !title.contains(['\n', '\r'])
                        && title.encode_utf16().count() <= 160
                        && text.len() <= 64000
                        && !text.contains('\0'),
                Self::AppendNote { text, .. } => valid(text, 64000),
                Self::ReplaceText { old, new, .. } =>
                    valid(old, 8192)
                        && valid(new, 8192)
                        && old != new
                        && !old.contains(['\r', '\n'])
                        && !new.contains(['\r', '\n']),
            },
            "Invalid arguments or text too long"
        );
        Ok(())
    }
    pub fn edit(&self) -> bool {
        matches!(self, Self::AppendNote { .. } | Self::ReplaceText { .. })
    }
}
#[derive(Serialize, Deserialize)]
pub struct Reply {
    pub result: Option<Value>,
    pub error: Option<String>,
}
impl Reply {
    pub fn error(s: &str) -> Self {
        Self {
            result: None,
            error: Some(s.into()),
        }
    }
}
pub fn pipe(key: &str) -> String {
    let digest = Sha256::digest(key.as_bytes());
    format!(
        r"\\.\pipe\Listven-MCP-{}",
        Uuid::from_slice(&digest[..16])
            .expect("SHA256 prefix")
            .simple()
    )
}
pub async fn send<T: Serialize>(s: &mut (impl AsyncWrite + Unpin), value: &T) -> Result<()> {
    let frame = serde_json::to_vec(value)?;
    ensure!(frame.len() <= MAX_FRAME, "Response too large");
    s.write_u32(frame.len() as u32).await?;
    s.write_all(&frame).await?;
    Ok(())
}
pub async fn receive<T: serde::de::DeserializeOwned>(
    s: &mut (impl AsyncRead + Unpin),
) -> Result<T> {
    let n = s.read_u32().await? as usize;
    ensure!(n <= MAX_FRAME, "Frame too large");
    let mut bytes = vec![0; n];
    s.read_exact(&mut bytes).await?;
    Ok(serde_json::from_slice(&bytes)?)
}
// Both ends prove possession of the pairing key without sending it over the pipe.
// Separate challenges and role bytes prevent replay and reflection.
pub async fn authenticate(
    s: &mut (impl AsyncRead + AsyncWrite + Unpin),
    key: &str,
    server: bool,
) -> Result<()> {
    let challenge = Uuid::new_v4();
    s.write_all(challenge.as_bytes()).await?;
    let mut other = [0; 16];
    s.read_exact(&mut other).await?;
    let sign = |role: bool, nonce: &[u8]| -> Result<Hmac<Sha256>> {
        let mut mac = Hmac::<Sha256>::new_from_slice(key.as_bytes())
            .map_err(|_| anyhow::anyhow!("Pairing failed"))?;
        mac.update(&[u8::from(role)]);
        mac.update(nonce);
        Ok(mac)
    };
    s.write_all(&sign(server, &other)?.finalize().into_bytes())
        .await?;
    let mut proof = [0; 32];
    s.read_exact(&mut proof).await?;
    sign(!server, challenge.as_bytes())?
        .verify_slice(&proof)
        .map_err(|_| anyhow::anyhow!("Pairing failed"))
}
