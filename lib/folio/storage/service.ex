defmodule Folio.Storage.Service do
  @moduledoc """
  Keeps files on disk, with AshStorage's `Disk` service.

  The folder is `config :folio, Folio.Storage.Service, root: "..."`.
  `STORAGE_PATH` sets it (`config/runtime.exs`), and each test run has its own
  (`config/test.exs`). A file's name in it is a random key that we made, never
  something a person sent.
  """

  alias AshStorage.Service.Context
  alias AshStorage.Service.Disk

  # Files are read a piece at a time, so a large one never sits in memory.
  @piece 65_536

  @doc "The folder the files are in."
  def root, do: :folio |> Application.fetch_env!(__MODULE__) |> Keyword.fetch!(:root)

  @doc "Where a stored file is."
  def path(key), do: Path.join(root(), key)

  @doc """
  Copies the file at `path` into storage under `key`. Returns what
  `Folio.Storage.Blob` keeps about it.
  """
  # The path is a temporary file that the server made.
  # sobelow_skip ["Traversal.FileModule"]
  def store(path, key) do
    with :ok <- Disk.upload(key, File.stream!(path, @piece), context()) do
      {:ok,
       %{
         key: key,
         byte_size: File.stat!(path).size,
         checksum: checksum(path),
         service_name: Disk,
         service_opts: %{root: root()}
       }}
    end
  end

  @doc "Deletes a stored file. It is fine when there is none."
  def delete(key), do: Disk.delete(key, context())

  @doc "The SHA-256 of the file at `path`, in lowercase hex."
  def sha256(path), do: path |> hash(:sha256) |> Base.encode16(case: :lower)

  # MD5 is what AshStorage keeps. It finds a file that broke on disk, and guards
  # nothing.
  defp checksum(path), do: path |> hash(:md5) |> Base.encode64()

  # The path is a temporary file that the server made.
  # sobelow_skip ["Traversal.FileModule"]
  defp hash(path, kind) do
    path
    |> File.stream!(@piece)
    |> Enum.reduce(:crypto.hash_init(kind), &:crypto.hash_update(&2, &1))
    |> :crypto.hash_final()
  end

  defp context, do: Context.new([root: root()], [])
end
