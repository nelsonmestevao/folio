defmodule FolioWeb.E2E.SysadminTest do
  @moduledoc "The tools under `/sysadmin`, which are LiveViews."
  # LiveViews and Oban's metrics use the database from processes of their own.
  use FolioWeb.E2ECase, async: false

  @moduletag browser_context_opts: [
               http_credentials: Map.new(Application.compile_env!(:folio, :sysadmin_auth))
             ]

  # Oban Web asks this process how Oban is doing. Oban leaves it out in the
  # manual mode the tests use.
  setup do
    conf = %{Oban.config() | testing: :disabled}
    start_supervised!({Oban.Sonar, conf: conf, name: Oban.Registry.via(conf.name, Oban.Sonar)})
    :ok
  end

  test "Oban Web opens with the password", %{conn: conn} do
    conn
    |> visit(~p"/sysadmin")
    |> click_link("Oban Web")
    |> assert_has("[data-phx-main].phx-connected")
    |> assert_has("a", text: "Queues")
  end
end
