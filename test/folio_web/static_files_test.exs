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
end
