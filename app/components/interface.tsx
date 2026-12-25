import { AccountMenu } from "@/components/account-menu";
import { BookList } from "@/components/book-list";
import { EmptyShelf } from "@/components/empty-shelf";
import { AddMenu, ArrangeMenu } from "@/components/shelf-menu";
import { Toast } from "@/components/toast";
import { DropHint, UploadDialog } from "@/components/upload-dialog";
import { useEngine } from "@/hooks/use-engine";

/** Whatever is open over the room now. The engine says what (engine/events.ts); each part asks for the rest itself. */
export function Interface() {
  const { menu, panel, empty, uploading, dropping } = useEngine((s) => ({
    menu: s.menu,
    panel: s.panel,
    empty: s.count === 0 && s.mode === "shelf",
    uploading: s.uploads.open,
    dropping: s.dropping,
  }));

  return (
    <>
      {menu === "add-menu" ? <AddMenu /> : null}
      {menu === "arrange-pop" ? <ArrangeMenu /> : null}
      {menu === "account-menu" ? <AccountMenu /> : null}
      {panel === "index" ? <BookList /> : null}
      {empty ? <EmptyShelf /> : null}
      {uploading ? <UploadDialog /> : null}
      {dropping ? <DropHint /> : null}
      <Toast />
    </>
  );
}
