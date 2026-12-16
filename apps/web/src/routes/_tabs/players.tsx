import { createFileRoute } from "@tanstack/react-router";
import { useLiveQuery } from "dexie-react-hooks";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppHeader } from "@/components/AppHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/db/db";
import { addPlayer } from "@/db/repo";

export const Route = createFileRoute("/players")({
  component: Players,
});

function Players() {
  const { t } = useTranslation();
  const players = useLiveQuery(() => db.players.orderBy("displayName").toArray());
  const [name, setName] = useState("");

  async function onAdd(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await addPlayer(db, name);
    setName("");
  }

  return (
    <>
      <AppHeader title={t("players.title")} back="/" />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
        <form onSubmit={(e) => void onAdd(e)} className="flex items-end gap-2">
          <div className="grid flex-1 gap-2">
            <Label htmlFor="new-player">{t("players.name")}</Label>
            <Input
              id="new-player"
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <Button type="submit" size="touch">
            {t("players.add")}
          </Button>
        </form>
        {players?.length === 0 && <p className="text-muted-foreground">{t("players.empty")}</p>}
        <ul className="flex flex-col gap-2">
          {players?.map((p) => (
            <li key={p.id}>
              <Card className="flex-row items-center justify-between py-3">
                <span className="font-medium">{p.displayName}</span>
                {p.isGuest && <Badge variant="secondary">{t("players.guest")}</Badge>}
              </Card>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
