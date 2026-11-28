import { useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import { getFirebase } from "../../firebase/app";
import { useLearning, useLearningStore } from "../../local/LearningProvider";
import { releaseQuarantine } from "../../local/queue";
import type { Owner } from "../../local/queue";
import type { LearningEvent } from "../../learning/types";
import { useSession } from "../../session/SessionProvider";
import { Icon } from "../../ui/Icon";
import { exportData, exportFileName, importEvents, parseImport } from "../../data/exportImport";

const loadHistory = () => import("../../firebase/history");

type Message = { kind: "ok" | "error"; text: string } | null;

/** "Your data": export the learning history as JSON, import one back (guests too). */
export function DataSection({ owner, synced }: { owner: Owner; /** A verified account: its history is in Firestore. */ synced: boolean }) {
  const { t } = useTranslation();
  const store = useLearningStore();
  const { quarantinedCount } = useLearning();
  const session = useSession();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"export" | "import" | "retry" | null>(null);
  const [message, setMessage] = useState<Message>(null);

  const remoteEvents = async (): Promise<LearningEvent[]> => {
    const fb = await getFirebase();
    if (!fb || owner === "guest") return [];
    const { readRemoteEvents } = await loadHistory();
    return readRemoteEvents(fb.db, owner);
  };

  const onExport = async () => {
    setBusy("export");
    setMessage(null);
    try {
      const snap = store.getSnapshot();
      const blob = await exportData({ owner, prefs: snap, remoteEvents: synced ? remoteEvents : undefined });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = exportFileName(Date.now(), snap.timeZone);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      console.warn("export failed", err);
      const offline = (err as { code?: unknown } | null)?.code === "offline";
      setMessage({ kind: "error", text: t(offline ? "settings.data.exportOffline" : "settings.data.exportFailed") });
    } finally {
      setBusy(null);
    }
  };

  /** "Try again": back into the pending queue, then a sync; one still rejected is quarantined again. */
  const onRetry = async () => {
    setBusy("retry");
    setMessage(null);
    try {
      const n = await releaseQuarantine(owner);
      await store.refreshCounts();
      // n = 0: another tab already released them; the refreshed count hides the note, say nothing.
      if (n > 0) {
        setMessage({ kind: "ok", text: t("settings.data.retrying", { count: n }) });
        void session.syncNow().catch(() => undefined);
      }
    } catch (err) {
      console.warn("retry failed", err);
      setMessage({ kind: "error", text: t("settings.data.retryFailed") });
    } finally {
      setBusy(null);
    }
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // the same file can be chosen again
    if (!file) return;
    setBusy("import");
    setMessage(null);
    try {
      const parsed = await parseImport(file);
      if (!parsed.ok) {
        setMessage({ kind: "error", text: t(`settings.data.reject.${parsed.reason}`) });
        return;
      }
      let knownIds: Set<string> | undefined;
      if (synced) {
        // Already-synced ids count as duplicates. Offline: the sync's own dedupe still skips them.
        knownIds = new Set((await remoteEvents().catch(() => [])).map((x) => x.id));
      }
      const res = await importEvents(parsed.events, { owner, store, knownIds });
      if (synced && res.added > 0) void session.syncNow().catch(() => undefined);
      const parts = [
        t("settings.data.added", { count: res.added }),
        t("settings.data.duplicates", { count: res.duplicates }),
        t("settings.data.skipped", { count: parsed.dropped }),
      ];
      setMessage({ kind: "ok", text: parts.join(t("settings.data.sep")) });
    } catch (err) {
      console.warn("import failed", err);
      setMessage({ kind: "error", text: t("settings.data.reject.unreadable") });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="set-section" aria-labelledby="h-data">
      <header>
        <h2 id="h-data">{t("settings.data.title")}</h2>
        <p>{t("settings.data.lede")}</p>
      </header>
      <div className="set-body">
        <div className="danger-row">
          <span>{t("settings.data.exportText")}</span>
          <button className="btn btn-secondary" type="button" disabled={busy !== null} aria-busy={busy === "export"} onClick={() => void onExport()}>
            <Icon name="download" size="sm" />
            {busy === "export" ? t("settings.data.exporting") : t("settings.data.export")}
          </button>
        </div>
        {owner !== "guest" && quarantinedCount > 0 && (
          <div className="danger-row" data-testid="data-quarantined">
            <p className="data-note">
              <Icon name="alert" size="sm" />
              <span>{t("settings.data.quarantined", { count: quarantinedCount })}</span>
            </p>
            <button className="btn btn-secondary" type="button" disabled={busy !== null} aria-busy={busy === "retry"} onClick={() => void onRetry()}>
              {t("settings.data.retry")}
            </button>
          </div>
        )}
        <div className="danger-row">
          <span>{t("settings.data.importText")}</span>
          <button className="btn btn-secondary" type="button" disabled={busy !== null} aria-busy={busy === "import"} onClick={() => input.current?.click()}>
            <Icon name="upload" size="sm" />
            {busy === "import" ? t("settings.data.importing") : t("settings.data.import")}
          </button>
          <input
            ref={input}
            type="file"
            accept="application/json,.json"
            hidden
            aria-label={t("settings.data.import")}
            data-testid="import-file"
            onChange={(e) => void onFile(e)}
          />
        </div>
        <p className="data-msg" role="status" data-testid="data-message">
          {message?.kind === "ok" ? message.text : ""}
        </p>
        {message?.kind === "error" && (
          <p className="field-error" role="alert" data-testid="data-error">
            {message.text}
          </p>
        )}
      </div>
    </section>
  );
}
