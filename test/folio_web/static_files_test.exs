defmodule FolioWeb.StaticFilesTest do
  use FolioWeb.ConnCase, async: true

  for path <- ~w(/media/oak.webp /media/type/garamond-r.bin /fonts/folio-serif.woff2
                 /icons/icon-192.png /pdfjs/cmaps/UniGB-UCS2-H.bcmap
                 /pdfjs/standard_fonts/FoxitSerif.pfb /sw.js) do
    test "#{path} is served", %{conn: conn} do
      assert conn |> get(unquote(path)) |> response(200)
    end
  end

  test "the manifest names icons that exist", %{conn: conn} do
    conn = get(conn, "/manifest.webmanifest")

    assert [type] = get_resp_header(conn, "content-type")
    assert type =~ "application/manifest+json"
    assert %{"icons" => [_ | _] = icons} = conn |> response(200) |> Jason.decode!()

    for %{"src" => src} <- icons do
      assert conn |> recycle() |> get(src) |> response(200)
    end
  end

  # `mix phx.digest` puts a hash in the names of files, and `~p` then links to those.
  test "a file at the top is there with a hash in its name too", %{conn: conn} do
    name = "manifest-#{String.duplicate("0", 32)}.webmanifest"
    path = Application.app_dir(:folio, "priv/static/#{name}")
    File.write!(path, "{}")
    on_exit(fn -> File.rm!(path) end)

    assert conn |> get("/#{name}?vsn=d") |> response(200) == "{}"
  end
end
