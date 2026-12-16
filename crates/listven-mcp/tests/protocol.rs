use listven_mcp::{Tool, authenticate};
use serde_json::{Value, json};

fn allowed(name: &str, args: Value) -> bool {
    serde_json::from_value::<Tool>(json!({"name":name,"arguments":args}))
        .is_ok_and(|t| t.validate().is_ok())
}
#[test]
fn narrow_tools_and_bounds() {
    assert!(allowed("list_notes", json!({})));
    assert!(!allowed("list_notes", json!({"limit":51})));
    assert!(!allowed("search_notes", json!({"query":"  "})));
    assert!(!allowed("read_note", json!({"id":"../private"})));
    assert!(!allowed("list_notes", json!({"includeDeleted":true})));
    assert!(!allowed("create_note", json!({"title":"two\nlines"})));
    assert!(!allowed(
        "create_note",
        json!({"title":"ok","text":"a".repeat(64001)})
    ));
    assert!(!allowed("append_note", json!({"text":"test"})));
    assert!(!allowed("delete_note", json!({})));
}
#[tokio::test]
async fn authenticate_both_ends() {
    for (other, role, expected) in [("A", true, true), ("B", true, false), ("A", false, false)] {
        let (mut client, mut host) = tokio::io::duplex(128);
        let (c, s) = tokio::join!(
            authenticate(&mut client, "A", false),
            authenticate(&mut host, other, role)
        );
        assert_eq!((c.is_ok(), s.is_ok()), (expected, expected));
    }
}
