defmodule FolioWeb.ReturnTo do
  @moduledoc """
  The page to go back to after signing in.

  A link to `/auth/user/google?return_to=<path>` names it. This plug keeps it in
  the session while the person is away at Google. A sign-in that names no page,
  or one on another site, forgets the page of an earlier one.
  """

  @behaviour Plug

  import Plug.Conn

  # What a browser could read as another site: "/\\host", "/<tab>/host" and so
  # on. `Phoenix.Controller.redirect/2` raises on the same ones, and on "\0".
  @unsafe ["\\", "\t", "\n", "\r", "\0", "/%09"]

  # The session is a cookie, which holds about 4,000 bytes in all.
  @max_bytes 1_000

  @impl true
  def init(opts), do: opts

  # Only where a sign-in starts. Google's answer comes to a path below it.
  @impl true
  def call(%{path_info: ["auth", "user", "google"]} = conn, _opts) do
    case local_path(conn.params["return_to"]) do
      nil -> delete_session(conn, :return_to)
      path -> put_session(conn, :return_to, path)
    end
  end

  def call(conn, _opts), do: conn

  @doc "The page to go back to, or the shelf."
  def get(conn), do: local_path(get_session(conn, :return_to)) || "/"

  @doc """
  Returns `path` when it is a page of this app, or `nil`.

      iex> FolioWeb.ReturnTo.local_path("/?book=1")
      "/?book=1"

      iex> FolioWeb.ReturnTo.local_path("https://example.org")
      nil

      iex> FolioWeb.ReturnTo.local_path("//example.org")
      nil
  """
  def local_path("//" <> _), do: nil

  def local_path("/" <> _ = path) when byte_size(path) <= @max_bytes do
    if not String.contains?(path, @unsafe), do: path
  end

  def local_path(_other), do: nil
end
