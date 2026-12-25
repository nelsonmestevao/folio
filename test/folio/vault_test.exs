defmodule Folio.VaultTest do
  use ExUnit.Case, async: true

  test "gives back what it encrypted" do
    ciphertext = Folio.Vault.encrypt!("a note in the margin")

    refute ciphertext =~ "margin"
    assert Folio.Vault.decrypt!(ciphertext) == "a note in the margin"
  end

  # Cloak gives `:error` as the value. AES.CTR would give garbage (CVE-2026-95105).
  test "notices text that was changed after it was encrypted" do
    ciphertext = Folio.Vault.encrypt!("a note in the margin")
    size = byte_size(ciphertext) - 1
    <<start::binary-size(^size), last>> = ciphertext

    assert Folio.Vault.decrypt!(start <> <<Bitwise.bxor(last, 1)>>) == :error
  end
end
