defmodule Folio.Library.BookFile do
  @moduledoc """
  The files a book can have, and the rules for each: how large it may be, how it
  has to begin, and what it is served as.

    * `pdf` - the book
    * `cover` - a picture of its cover
    * `source` - the text or EPUB that the book was made from
    * `map` - JSON that says where each line of the source went
  """

  @mb 1024 * 1024

  @files %{
    pdf: %{
      max: 200 * @mb,
      starts_with: "%PDF-",
      is: "a PDF",
      content_type: "application/pdf"
    },
    cover: %{
      max: 5 * @mb,
      starts_with: <<0xFF, 0xD8, 0xFF>>,
      is: "a JPEG picture",
      content_type: "image/jpeg"
    },
    # A text or an EPUB: a browser should show neither.
    source: %{
      max: 50 * @mb,
      starts_with: "",
      is: "a file",
      content_type: "application/octet-stream"
    },
    map: %{
      max: 20 * @mb,
      starts_with: "{",
      is: "a JSON object",
      content_type: "application/json"
    }
  }

  @names Map.keys(@files)

  @doc "The names of the files."
  def names, do: @names

  @doc "The most bytes a file may have."
  def max(name), do: @files[name].max

  @doc "What a file is served as, whatever was said about it at upload."
  def content_type(name), do: @files[name].content_type

  @doc """
  What the name of a file ends in. The source at `path` is an EPUB, which is a
  ZIP, or else a text. What the uploader called it doesn't count: it could be a
  program.
  """
  def extension(:pdf, _path), do: ".pdf"
  def extension(:cover, _path), do: ".jpg"
  def extension(:map, _path), do: ".json"

  def extension(:source, path),
    do: if(first_bytes(path, 4) == "PK\x03\x04", do: ".epub", else: ".txt")

  @doc "Says what is wrong with the file at `path`, or `:ok`."
  # The path is a temporary file that the server made.
  # sobelow_skip ["Traversal.FileModule"]
  def check(name, path) do
    %{max: max, starts_with: start, is: is} = @files[name]

    cond do
      File.stat!(path).size > max -> {:error, too_large(max)}
      first_bytes(path, byte_size(start)) != start -> {:error, "is not #{is}"}
      # Only a source gets this far. All empty ones would be the same book.
      File.stat!(path).size == 0 -> {:error, "is empty"}
      true -> :ok
    end
  end

  @doc """
  What tells a book apart from others: the SHA-256 of the file it was made from.
  That is the source when there is one, since a text can be typeset in many ways,
  and else the PDF. `paths` has the path of each file by name.
  """
  def fingerprint(%{source: path}), do: Folio.Storage.Service.sha256(path)
  def fingerprint(%{pdf: path}), do: Folio.Storage.Service.sha256(path)

  @doc "What to say about a file over its limit."
  def too_large(max), do: "is larger than #{div(max, @mb)} MB"

  defp first_bytes(_path, 0), do: ""

  # sobelow_skip ["Traversal.FileModule"]
  defp first_bytes(path, count) do
    File.open!(path, [:read, :binary, :raw], fn file ->
      case :file.read(file, count) do
        {:ok, bytes} -> bytes
        :eof -> ""
      end
    end)
  end
end
