defmodule FolioWeb.FakeGoogleAdapter do
  @moduledoc """
  Sends the requests that the server makes to the fake Google straight to our
  endpoint, since `mix test` runs no web server. `mix test.e2e` does, and there
  they go over HTTP.
  """

  @behaviour Assent.HTTPAdapter

  alias Assent.HTTPAdapter.HTTPResponse

  @impl true
  def request(method, url, body, headers, _opts) do
    # In a process of its own, like a request to a server.
    conn =
      Task.await(
        Task.async(fn ->
          method
          |> Plug.Test.conn(url, body)
          |> Plug.Conn.merge_req_headers(headers)
          |> FolioWeb.Endpoint.call([])
        end)
      )

    {:ok, %HTTPResponse{status: conn.status, headers: conn.resp_headers, body: conn.resp_body}}
  end
end
