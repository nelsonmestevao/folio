ExUnit.start()
Ecto.Adapters.SQL.Sandbox.mode(Folio.Repo, :manual)

# os_mon's helper programs print "Erlang has closed" when the VM stops under
# them. Stopping os_mon first keeps that out of the test output.
ExUnit.after_suite(fn _ -> Application.stop(:os_mon) end)
