defmodule FolioWeb.BookUpload do
  @moduledoc """
  Reads the body of `POST /books`: a form with the parts `meta`, `pdf`, `cover`,
  `source` and `map`.

  `Plug.Parsers` has one limit for all files together, and reads the body before
  anyone looks at who sent it. This reads it when it is asked to, into temporary
  files, and stops writing a part as soon as it is over its own limit.
  """

  import Plug.Conn

  alias Folio.Library.BookFile

  require Logger

  @names ["meta" | Enum.map(BookFile.names(), &to_string/1)]
  @limits Map.new(BookFile.names(), &{to_string(&1), BookFile.max(&1)})
          |> Map.put("meta", 1024 * 1024)

  # All parts at their limit, and room for what stands between them.
  @max_body Enum.sum(Map.values(@limits)) + 1024 * 1024
  @max_parts 10

  # The server gives up on a sender who takes longer than 15 seconds for one
  # `read_length`. With this one, 5 KB a second is enough.
  @read_opts [length: 1024 * 1024, read_length: 65_536]
  @header_opts [length: 16_384, read_length: 16_384, read_timeout: 15_000]

  @doc """
  Reads the form, and calls `fun` with a conn and one of:

    * `{:ok, paths}` - each part that was sent, by name, as the path of a
      temporary file
    * `{:error, status, errors}` - what is wrong with it

  The temporary files are gone afterwards, even after a crash. A connection can
  outlive many requests, so it is not enough that Plug deletes them when the
  process ends.
  """
  def read(conn, fun) do
    paths = Map.new(@names, &{&1, Plug.Upload.random_file!("book")})

    try do
      {conn, result} = read_form(conn, paths)
      fun.(conn, result)
    after
      Enum.each(paths, fn {_name, path} -> Plug.Upload.delete(path) end)
    end
  end

  @doc """
  Reads the body and throws it away. A browser that is still sending when the
  answer comes shows a network error and not the answer.
  """
  def discard(conn) do
    if too_long?(conn), do: close(conn), else: discard(conn, @max_body)
  end

  defp discard(conn, left) when left < 0, do: close(conn)

  defp discard(conn, left) do
    case read_body(conn, @read_opts) do
      {:more, data, conn} -> discard(conn, left - byte_size(data))
      {:ok, _data, conn} -> conn
      {:error, _reason} -> close(conn)
    end
  end

  defp read_form(conn, paths) do
    cond do
      too_long?(conn) ->
        {close(conn), {:error, 413, [error(nil, "The upload is too large.")]}}

      not form?(conn) ->
        {discard(conn), {:error, 422, [error(nil, "Send the book as multipart/form-data.")]}}

      true ->
        read_parts(conn, %{paths: paths, left: @max_body, parts: 0, seen: [], error: nil})
    end
  end

  defp form?(conn) do
    with [type] <- get_req_header(conn, "content-type"),
         {:ok, "multipart", "form-data", %{"boundary" => _}} <-
           Plug.Conn.Utils.content_type(type) do
      true
    else
      _ -> false
    end
  end

  # After an error the rest is read too, but not kept: see `discard/1`.
  defp read_parts(conn, state) do
    case read_part_headers(conn, @header_opts) do
      {:ok, headers, conn} ->
        state = %{state | parts: state.parts + 1, left: state.left - headers_size(headers)}
        {conn, state} = read_part(conn, name(headers), state)

        if state.left < 0 or state.parts > @max_parts,
          do: {close(conn), {:error, 413, [error(nil, "The upload is too large.")]}},
          else: read_parts(conn, state)

      {:done, conn} ->
        {conn, result(state)}

      {:error, :too_large, conn} ->
        {close(conn), {:error, 413, [error(nil, "The upload is too large.")]}}
    end
  rescue
    # What Plug.Conn raises for a form that stops halfway, or isn't one.
    e in [RuntimeError, MatchError] ->
      Logger.info("Could not read an upload: #{Exception.message(e)}")
      {close(conn), {:error, 422, [error(nil, "The upload was cut short.")]}}
  end

  defp read_part(conn, name, %{error: nil} = state) do
    cond do
      name not in @names ->
        skip(conn, fail(state, 422, nil, "The form has a part that doesn't belong there."))

      name in state.seen ->
        skip(conn, fail(state, 422, name, "is there twice"))

      true ->
        save(conn, name, %{state | seen: [name | state.seen]})
    end
  end

  defp read_part(conn, _name, state), do: skip(conn, state)

  # The path is a temporary file that Plug made.
  # sobelow_skip ["Traversal.FileModule"]
  defp save(conn, name, state) do
    File.open!(state.paths[name], [:write, :binary, :raw], fn file ->
      write(conn, file, name, @limits[name], state)
    end)
  end

  defp write(conn, file, name, room, state) do
    {more, data, conn} = read_part_body(conn, @read_opts)
    room = room - byte_size(data)
    state = %{state | left: state.left - byte_size(data)}

    if room < 0 do
      state = fail(state, 413, name, BookFile.too_large(@limits[name]))
      if more == :more, do: skip(conn, state), else: {conn, state}
    else
      keep!(file, data)
      if more == :more, do: write(conn, file, name, room, state), else: {conn, state}
    end
  end

  # A full disk is our fault, not the sender's, so not a MatchError.
  defp keep!(file, data) do
    with {:error, reason} <- :file.write(file, data) do
      raise File.Error, reason: reason, action: "write an upload to", path: "a temporary file"
    end
  end

  defp skip(conn, %{left: left} = state) when left < 0, do: {conn, state}

  defp skip(conn, state) do
    {more, data, conn} = read_part_body(conn, @read_opts)
    state = %{state | left: state.left - byte_size(data)}
    if more == :more, do: skip(conn, state), else: {conn, state}
  end

  defp result(%{error: nil} = state), do: {:ok, Map.take(state.paths, state.seen)}
  defp result(%{error: {status, error}}), do: {:error, status, [error]}

  defp fail(state, status, field, message),
    do: %{state | error: {status, error(field, message)}}

  defp error(field, message), do: %{field: field, message: message}

  defp name(headers) do
    with {_, disposition} <- List.keyfind(headers, "content-disposition", 0),
         [_, params] <- :binary.split(disposition, ";"),
         %{"name" => name} <- Plug.Conn.Utils.params(params) do
      name
    else
      _ -> nil
    end
  end

  defp headers_size(headers),
    do: Enum.sum_by(headers, fn {key, value} -> byte_size(key) + byte_size(value) end)

  defp too_long?(conn) do
    with [length] <- get_req_header(conn, "content-length"),
         {length, ""} <- Integer.parse(length) do
      length > @max_body
    else
      _ -> false
    end
  end

  # What is left of the body would be read as the next request.
  defp close(conn), do: put_resp_header(conn, "connection", "close")
end
