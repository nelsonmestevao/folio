import { useQuery } from "@tanstack/react-query";

import { Kinds } from "@/components/binding-panel";
import { HowTo } from "@/components/how-to";
import { IconButton } from "@/components/icon";
import { Panel } from "@/components/panel";
import { PaperEditor } from "@/components/paper-panel";
import { Switch } from "@/components/switch";
import { type Tab, Tabs } from "@/components/tabs";
import { act } from "@/engine/events.ts";
import type { SettingsPart, SettingsView } from "@/engine/views.ts";
import { useEngine } from "@/hooks/use-engine";
import { useNarrow, usePhoneShelf } from "@/hooks/use-phone-shelf";
import { bytes } from "@/lib/bytes";

const PARTS: Tab<SettingsPart>[] = [
  { key: "app", name: "Settings" },
  { key: "help", name: "How to" },
];
const SWATCH = "#6b2238"; // the cloth and the leather are shown in this colour

/** What holds for every book, in this browser. And how things are done. */
export function SettingsPanel() {
  const phone = usePhoneShelf();
  const narrow = useNarrow();
  const settings = useEngine((s) => s.settings);
  if (!settings) return null;
  const { part } = settings;

  return (
    <Panel
      side="right"
      label="Settings"
      title="Settings"
      back={phone ? "more-btn" : narrow ? "account-btn" : "settings-btn"}
    >
      <Tabs label="Settings" tabs={PARTS} tab={part} onPick={(next) => act().showSettings(next)} />
      {part === "app" ? <Settings settings={settings} /> : <HowTo />}
    </Panel>
  );
}

function Settings({ settings }: { settings: SettingsView }) {
  const { paper, wears, strong, binding, hasBooks } = settings;

  return (
    <div data-pane="app">
      <section>
        <h3>Paper</h3>
        <PaperEditor paper={paper} onChange={(next, final) => act().setLibraryPaper(next, final)} />
      </section>
      <section>
        <Switch
          name="Wears as you read"
          label="Books wear as you read them"
          on={wears}
          onTurn={(on) => act().setWears(on)}
        />
        <Switch
          name="Strong shine-through"
          label="The other side’s print shows through more strongly"
          on={strong}
          onTurn={(on) => act().setStrongThrough(on)}
        />
        <Switch
          name="Book sounds"
          label="Page turns, typing and post-its"
          on={settings.sounds}
          onTurn={(on) => act().setSounds(on)}
        />
      </section>
      <section>
        <h3>New books</h3>
        <Kinds
          label="Binding for new books"
          kind={binding}
          cloth={SWATCH}
          onPick={(kind) => act().setNewBinding(kind)}
        />
      </section>
      <Storage hasBooks={hasBooks} />
    </div>
  );
}

async function readStorage() {
  const { storage } = navigator;
  const [room, kept] = await Promise.all([storage?.estimate?.(), storage?.persisted?.()]);
  return { used: room?.usage, all: room?.quota, kept };
}

/** How much this browser keeps, and the books in one file. */
function Storage({ hasBooks }: { hasBooks: boolean }) {
  const { data } = useQuery({
    queryKey: ["storage"],
    queryFn: readStorage,
    networkMode: "always",
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const { used, all, kept } = data ?? {};
  const share = used !== undefined && all ? Math.max(1, (100 * used) / all) : 0;

  return (
    <section>
      <div className="line">
        <span>Storage</span>
        <span className="quiet" id="st-storage">
          {used === undefined ? "" : all ? `${bytes(used)} of ${bytes(all)}` : bytes(used)}
        </span>
      </div>
      <div className="meter">
        <i id="st-bar" style={{ width: `${share.toFixed(1)}%` }} />
      </div>
      <div className="line" style={{ marginTop: 6 }}>
        <span>Backup</span>
        <span style={{ display: "flex" }}>
          <IconButton
            id="st-save"
            icon="keep"
            name="Save your books in one file"
            disabled={!hasBooks}
            onClick={() => act().saveBackup()}
          />
          <IconButton
            id="st-back"
            icon="bring"
            name="Bring a backup back"
            onClick={() => act().pickBackup()}
          />
        </span>
      </div>
      <p className="quiet">It holds the books that you added, opened here or wrote in.</p>
      {/* (the browser may clear it all unless the app is on the Home Screen) */}
      {kept === false ? (
        <p className="quiet" id="st-keep">
          This browser may forget your shelves, your place in each book, and notes that wait to be
          sent. It is less likely to if you add Folio to the Home Screen.
        </p>
      ) : null}
    </section>
  );
}
