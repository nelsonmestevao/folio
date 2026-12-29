import { AccountMenu } from "@/components/account-menu";
import { BookList } from "@/components/book-list";
import { BookPanel } from "@/components/book-panel";
import { ContentsPanel } from "@/components/contents-panel";
import { DictionariesPanel } from "@/components/dictionaries-panel";
import { DictionaryBar } from "@/components/dictionary-bar";
import { DictionaryChoice } from "@/components/dictionary-choice";
import { EmptyShelf } from "@/components/empty-shelf";
import { Finder } from "@/components/finder";
import { FlagTip } from "@/components/flag-tip";
import { GoToPage } from "@/components/go-to-page";
import { InkTools } from "@/components/ink-tools";
import { PageText } from "@/components/page-text";
import { CoveredWord, LineBar, PickedWords } from "@/components/picked-words";
import { RestoreDialog } from "@/components/restore-dialog";
import { RoomPanel } from "@/components/room-panel";
import { SettingsPanel } from "@/components/settings-panel";
import { AddMenu, ArrangeMenu, MoreMenu, ShelvesMenu } from "@/components/shelf-menu";
import { ShelfPanel } from "@/components/shelf-panel";
import { Toast } from "@/components/toast";
import { ToolsMenu, Tray } from "@/components/tray";
import { TypedNote } from "@/components/typed-note";
import { DropHint, UploadDialog } from "@/components/upload-dialog";
import { useEngine } from "@/hooks/use-engine";

/** Whatever is open over the room now. The engine says what (engine/events.ts); each part asks for the rest itself. */
export function Interface() {
  const { menu, panel, empty, uploading, restore, dropping } = useEngine((s) => ({
    menu: s.menu,
    panel: s.panel,
    empty: s.count === 0 && s.mode === "shelf",
    uploading: s.uploads.open,
    restore: s.restore,
    dropping: s.dropping,
  }));

  return (
    <>
      <PageText />
      <Tray />
      {menu === "more-menu" ? <MoreMenu /> : null}
      {menu === "shelves-menu" ? <ShelvesMenu /> : null}
      {menu === "add-menu" ? <AddMenu /> : null}
      {menu === "arrange-pop" ? <ArrangeMenu /> : null}
      {menu === "account-menu" ? <AccountMenu /> : null}
      {menu === "light-pop" ? <RoomPanel /> : null}
      {menu === "goto" ? <GoToPage /> : null}
      {menu === "tools-menu" ? <ToolsMenu /> : null}
      {menu === "ink-pop" ? <InkTools /> : null}
      {panel === "index" ? <BookList /> : null}
      {panel === "book" ? <ContentsPanel /> : null}
      {panel === "details" ? <BookPanel /> : null}
      {panel === "settings" ? <SettingsPanel /> : null}
      {panel === "shelf" ? <ShelfPanel /> : null}
      {panel === "dictionaries" ? <DictionariesPanel /> : null}
      <Finder />
      <PickedWords />
      <DictionaryBar />
      <DictionaryChoice />
      <LineBar />
      <CoveredWord />
      <TypedNote />
      <FlagTip />
      {empty ? <EmptyShelf /> : null}
      {uploading ? <UploadDialog /> : null}
      {restore ? <RestoreDialog ask={restore} /> : null}
      {dropping ? <DropHint /> : null}
      <Toast />
    </>
  );
}
