defmodule FolioWeb.BookUploadController do
  @moduledoc """
  Adds a book to the shelf: `POST /books`, a form with the parts

    * `meta` - JSON with the book's fields (see `Folio.Library.Book`), in the
      names that the RPC client uses. A `size` in it is ignored: the server
      measures the PDF.
    * `pdf`, and maybe `cover`, `source` and `map` (see `Folio.Library.BookFile`)

  It answers with JSON:

    * 201 `{id}` - the new book
    * 409 `{id}` - the same file is on the shelf already, as this book. The server
      tells by the SHA-256 of the source, or of the PDF without one.
    * 401, 413 and 422 `{errors: [{field, message}]}` - nobody is signed in, a
      part is too large, or something is wrong with the book

  The CSRF token has to be in the `x-csrf-token` header, since it is checked
  before the body is read. A wrong one counts as signed out.
  """

  use FolioWeb, :controller

  alias Folio.Library
  alias Folio.Library.BookFile
  alias FolioWeb.BookUpload
  alias FolioWeb.SmallShape

  @file_names Enum.map(BookFile.names(), &to_string/1)

  def create(%{assigns: %{current_user: %{} = user}} = conn, _params) do
    BookUpload.read(conn, fn conn, form ->
      with {:ok, paths} <- form,
           {:ok, attrs} <- attrs(paths),
           {:ok, book} <- Library.upload_book(attrs, actor: user) do
        conn |> put_status(201) |> json(%{id: book.id})
      else
        {:error, {:already_here, id}} -> conn |> put_status(409) |> json(%{id: id})
        {:error, status, errors} -> refuse(conn, status, errors)
        {:error, %Ash.Error.Invalid{errors: errors}} -> refuse(conn, 422, describe(errors))
        {:error, error} -> raise error
      end
    end)
  end

  def create(conn, _params) do
    conn
    |> BookUpload.discard()
    |> refuse(401, [%{field: nil, message: "Sign in to add a book."}])
  end

  defp refuse(conn, status, errors), do: conn |> put_status(status) |> json(%{errors: errors})

  defp attrs(paths) do
    {meta, files} = Map.pop(paths, "meta")

    with {:ok, meta} <- decode(meta),
         # A file is only ever one that was sent, never one that `meta` names.
         false <- Enum.any?(@file_names, &Map.has_key?(meta, &1)),
         # Ash crashes on a list of records that isn't one, or holds anything but maps.
         true <- lines?(meta["outline"]) do
      {:ok, Map.merge(meta, Map.new(files, fn {name, path} -> {name, upload(path)} end))}
    else
      :too_large ->
        {:error, 422, [%{field: "meta", message: "has too many entries, or too large a value"}]}

      _ ->
        {:error, 422, [%{field: "meta", message: "is not the JSON of a book"}]}
    end
  end

  defp lines?(nil), do: true
  defp lines?(outline), do: is_list(outline) and Enum.all?(outline, &is_map/1)

  defp upload(path), do: %Plug.Upload{path: path, filename: Path.basename(path)}

  defp decode(nil), do: :error

  # The path is a temporary file that `FolioWeb.BookUpload` made.
  # sobelow_skip ["Traversal.FileModule"]
  defp decode(path) do
    case path |> File.read!() |> Jason.decode() do
      {:ok, %{} = meta} ->
        if SmallShape.small?(meta),
          do: {:ok, meta |> Map.delete("size") |> tidy()},
          else: :too_large

      _ ->
        :error
    end
  end

  # From the browser's names to ours. The titles in a PDF sometimes hold null
  # bytes, which Postgres can't store.
  defp tidy(%{} = map),
    do: Map.new(map, fn {key, value} -> {Macro.underscore(key), tidy(value)} end)

  defp tidy(list) when is_list(list), do: Enum.map(list, &tidy/1)
  defp tidy(text) when is_binary(text), do: String.replace(text, "\0", "")
  defp tidy(other), do: other

  defp describe(errors) do
    for error <- errors do
      %{field: field(error), message: message(error)}
    end
  end

  # Like "look.cloth" or "outline.3.title"
  defp field(error) do
    name = Map.get(error, :field) || Map.get(error, :input)

    case List.wrap(Map.get(error, :path)) ++ List.wrap(name) do
      [] -> nil
      path -> Enum.map_join(path, ".", &camelize/1)
    end
  end

  defp camelize(name) when is_integer(name), do: name

  defp camelize(name) do
    [first | rest] = name |> to_string() |> String.split("_")
    Enum.join([first | Enum.map(rest, &String.capitalize/1)])
  end

  defp message(%Ash.Error.Changes.Required{}), do: "is missing"
  defp message(%Ash.Error.Invalid.NoSuchInput{}), do: "is not a field of a book"

  defp message(%{message: message} = error) when is_binary(message) do
    Enum.reduce(Map.get(error, :vars) || [], message, fn {key, value}, message ->
      String.replace(message, "%{#{key}}", fn _ -> text(value) end)
    end)
  end

  defp message(_error), do: "is not valid"

  defp text(value) when is_binary(value), do: value
  defp text(value), do: inspect(value)
end
