//! Interfaces only. No transport, credentials or background sync in v1.
use serde_json::Value;
use uuid::Uuid;
pub enum Change {
    Upsert { metadata: Value, document: Value },
    Tombstone,
}
pub struct Operation {
    pub device: Uuid,
    pub note: Uuid,
    pub parent: Option<Uuid>,
    pub rev: Uuid,
    pub change: Change,
}
pub trait Journal {
    type Error;
    fn append(&mut self, operation: &Operation) -> Result<(), Self::Error>;
    fn pending(&self) -> Result<Vec<Operation>, Self::Error>;
}
pub trait SyncProvider {
    type Error;
    fn push(&self, operations: &[Operation]) -> Result<(), Self::Error>;
    fn pull(&self, cursor: Option<&str>) -> Result<(Vec<Operation>, String), Self::Error>;
}
pub trait TokenVault {
    type Error;
    fn store(&self, account: &str, secret: &[u8]) -> Result<(), Self::Error>;
    fn load(&self, account: &str) -> Result<Option<Vec<u8>>, Self::Error>;
}
