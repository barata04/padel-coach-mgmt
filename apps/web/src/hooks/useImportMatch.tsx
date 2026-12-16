// Import a match from an exported JSON file (S2 D7). Used by Profile and New match (S3c §3.3).
import { type ChangeEvent, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { db } from "@/db/db";
import { importMatch } from "@/db/repo";

export function useImportMatch(onImported?: (matchId: string, asCopy: boolean) => void) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);

  async function onChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      setStatus(t("import.invalidFile"));
      return;
    }
    const r = await importMatch(db, data);
    if (r.ok) {
      setStatus(r.asCopy ? t("import.importedAsCopy") : t("import.imported"));
      onImported?.(r.matchId, r.asCopy);
    } else {
      setStatus(t(r.reason === "invalid_file" ? "import.invalidFile" : "import.badLog"));
    }
  }

  const fileInput = (
    <input
      ref={input}
      type="file"
      accept="application/json,.json"
      className="hidden"
      data-testid="import-input"
      onChange={(e) => void onChange(e)}
    />
  );
  return { pick: () => input.current?.click(), fileInput, status };
}
