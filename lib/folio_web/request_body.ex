defmodule FolioWeb.RequestBody do
  @moduledoc """
  For routes that look at who sent a request before they read its body.
  """

  import Plug.Conn

  # The server gives up on a sender who takes longer than 15 seconds for one
  # `read_length`. With this one, 5 KB a second is enough.
  @read_opts [length: 1024 * 1024, read_length: 65_536]

  # In words, so 128 MB. Plug's own limit is a quarter of it, for bodies of 1 MB.
  # A full page of strokes needs about half.
  @max_heap 16_000_000

  @doc "How to read a piece of a body."
  def read_opts, do: @read_opts

  @doc """
  Reads JSON of at most `max` bytes: `{:ok, value, conn}`, or `{:error, why, conn}`
  with `:too_large` or `:invalid`. Few bytes can take a lot of memory once they are
  decoded, and there is a limit to that too.
  """
  def read_json(conn, max) do
    with false <- too_long?(conn, max),
         {:ok, body, conn} <- read(conn, max, []) do
      decode(conn, body)
    else
      true -> {:error, :too_large, close(conn)}
      {:error, conn} -> {:error, :too_large, conn}
    end
  end

  defp decode(conn, body) do
    # Plug's parser has the limit on memory. The body is read already, so it
    # gets that in place of a function that reads it.
    opts =
      Plug.Parsers.JSON.init(
        json_decoder: Phoenix.json_library(),
        max_parse_heap_size: @max_heap,
        body_reader: {__MODULE__, :already_read, [body]}
      )

    Plug.Parsers.JSON.parse(conn, "application", "json", %{}, opts)
  rescue
    Plug.Parsers.RequestTooLargeError -> {:error, :too_large, conn}
    Plug.Parsers.ParseError -> {:error, :invalid, conn}
  end

  @doc false
  def already_read(conn, _opts, body), do: {:ok, body, conn}

  defp read(conn, left, read) do
    case read_body(conn, @read_opts) do
      {_more, data, conn} when byte_size(data) > left -> {:error, close(conn)}
      {:more, data, conn} -> read(conn, left - byte_size(data), [read | data])
      {:ok, data, conn} -> {:ok, IO.iodata_to_binary([read | data]), conn}
      {:error, _reason} -> {:error, close(conn)}
    end
  end

  @doc """
  Reads the body and throws it away, unless it is over `max` bytes. A browser that
  is still sending when the answer comes shows a network error and not the answer.
  """
  def discard(conn, max), do: if(too_long?(conn, max), do: close(conn), else: skip(conn, max))

  defp skip(conn, left) when left < 0, do: close(conn)

  defp skip(conn, left) do
    case read_body(conn, @read_opts) do
      {:more, data, conn} -> skip(conn, left - byte_size(data))
      {:ok, _data, conn} -> conn
      {:error, _reason} -> close(conn)
    end
  end

  @doc "Whether the sender says that the body is over `max` bytes."
  def too_long?(conn, max) do
    with [length] <- get_req_header(conn, "content-length"),
         {length, ""} <- Integer.parse(length) do
      length > max
    else
      _ -> false
    end
  end

  @doc "For a body that wasn't read to its end: the rest would be taken for the next request."
  def close(conn), do: put_resp_header(conn, "connection", "close")
end
