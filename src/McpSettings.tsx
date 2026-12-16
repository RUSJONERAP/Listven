import { useEffect, useState } from "react";
import { Copy, Unplug, Cable, Check } from "lucide-react";
import { ask } from "./Ask";
import { call, t } from "./model";

type Access = Record<
  "enabled" | "search" | "read" | "create" | "edit",
  boolean
>;
type Config = { command: string; env: { LISTVEN_MCP_KEY: string } };
export function McpSettings() {
  const [access, set] = useState<Access>();
  const [saving, setSaving] = useState(false);
  const [manual, setManual] = useState("");
  const [copied, mark] = useState("");
  const [error, fail] = useState("");
  useEffect(() => {
    void call<Access>("mcpStatus")
      .then(set)
      .catch((e) => fail(String(e)));
  }, []);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => mark(""), 2400);
    return () => clearTimeout(id);
  }, [copied]);
  async function change(k: keyof Access, enabled: boolean) {
    if (!access || saving) return;
    if (
      k === "enabled" &&
      !enabled &&
      (await ask({
        title: t("Отключить MCP?", "Disable MCP?"),
        detail: t(
          "Ключ всех клиентов будет отозван. При следующем подключении потребуется новая конфигурация.",
          "All clients will lose access. You will need a new configuration to reconnect.",
        ),
        accept: t("Отключить", "Disable"),
        danger: true,
      })) === null
    )
      return;
    setSaving(true);
    fail("");
    mark("");
    setManual("");
    try {
      set(await call<Access>("mcpAccess", { ...access, [k]: enabled }));
    } catch (e) {
      fail(String(e));
    } finally {
      setSaving(false);
    }
  }
  async function copy(format: string) {
    fail("");
    try {
      const c = await call<Config>("mcpCredentials");
      const config =
        format === "Codex"
          ? "[mcp_servers.listven]\ncommand = " +
            JSON.stringify(c.command) +
            "\ntool_timeout_sec = 75\n\n[mcp_servers.listven.env]\nLISTVEN_MCP_KEY = " +
            JSON.stringify(c.env.LISTVEN_MCP_KEY)
          : JSON.stringify({ mcpServers: { listven: c } }, null, 2);
      try {
        await navigator.clipboard.writeText(config);
        setManual("");
      } catch {
        setManual(config);
        return;
      }
      mark(format);
    } catch (e) {
      fail(String(e));
    }
  }
  const row = (k: keyof Access, label: string) => (
    <label key={k}>
      {label}
      <input
        type="checkbox"
        data-access={k}
        disabled={!access || saving || (k === "edit" && !access.read)}
        checked={!!access?.[k]}
        onChange={(e) => void change(k, e.target.checked)}
      />
    </label>
  );
  return (
    <div className="mcp">
      <div className="setting-group">
        {row("enabled", t("Доступ ИИ через MCP", "AI access via MCP"))}
      </div>
      {access?.enabled ? (
        <>
          <div className="setting-group">
            {row(
              "search",
              t("Поиск и заголовки результатов", "Search and result titles"),
            )}
            {row("read", t("Список и чтение заметок", "List and read notes"))}
            {row(
              "create",
              t("Создание без подтверждения", "Create without confirmation"),
            )}
            {row(
              "edit",
              t("Правки с подтверждением", "Edit with confirmation"),
            )}
          </div>
          <small>
            {t(
              "Скопируйте настройки в доверенный клиент. Ключ общий для всех подключений. При отключении MCP он будет отозван.",
              "Copy settings into a trusted client. Disabling MCP revokes the shared key for all clients.",
            )}
          </small>
          <div className="line">
            {["Codex", "JSON"].map((f) => (
              <button key={f} onClick={() => void copy(f)} disabled={saving}>
                {copied === f ? <Check /> : <Copy />}
                {copied === f ? t("Скопировано", "Copied") : f}
              </button>
            ))}
          </div>
          <small>
            {t(
              "Listven должен быть открыт. Клиент может передавать текст в облако. Корзина и файлы недоступны.",
              "Keep Listven open. Clients may send text to the cloud. Trash and file contents are excluded.",
            )}
          </small>
        </>
      ) : (
        <div className="mcp-empty">
          {access ? <Unplug /> : <Cable />}
          <strong>
            {t("Подключите ИИ к Listven", "Connect AI to Listven")}
          </strong>
          <small>
            {t(
              "Выберите, что разрешить Codex и другим локальным MCP-клиентам. Все разрешения изначально выключены.",
              "Choose what Codex and other local MCP clients can do. All permissions start off.",
            )}
          </small>
        </div>
      )}
      {manual && access?.enabled && (
        <label>
          {t(
            "Скопируйте ключ и настройки вручную",
            "Copy key and configuration manually",
          )}
          <textarea
            readOnly
            autoFocus
            onFocus={(e) => e.target.select()}
            value={manual}
          />
        </label>
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
