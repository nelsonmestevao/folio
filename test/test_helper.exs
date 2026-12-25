ExUnit.start()
# Browser tests run only with `mix test.e2e`, which adds `--only e2e`.
ExUnit.configure(exclude: [:e2e])
Ecto.Adapters.SQL.Sandbox.mode(Folio.Repo, :manual)

# `config/runtime.exs` sets `:playwright` only for `mix test.e2e`, so this is
# what asks for the browser. The base URL comes from the running endpoint.
if Application.get_env(:phoenix_test, :playwright) do
  Application.put_env(:phoenix_test, :base_url, FolioWeb.Endpoint.url())
  {:ok, _} = PhoenixTest.Playwright.Supervisor.start_link()
end

# os_mon's helper programs print "Erlang has closed" when the VM stops under
# them. Stopping os_mon first keeps that out of the test output.
ExUnit.after_suite(fn _ -> Application.stop(:os_mon) end)

# The files of the books that the tests uploaded (see config/test.exs).
ExUnit.after_suite(fn _ -> File.rm_rf!(Folio.Storage.Service.root()) end)
