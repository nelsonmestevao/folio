# Compiled only in development and tests, so production has neither the module
# nor its routes: the router asks whether the module exists.
if Mix.env() in [:dev, :test] do
  defmodule FolioWeb.FakeGoogle do
    @moduledoc """
    Stands in for Google when there are no Google credentials: a small OpenID
    Connect provider at `/fake-google` that offers two people and asks for no
    password. Folio talks to it as it talks to Google, with the same checks.
    """

    use Plug.Router
    use Phoenix.Component

    alias JOSE.JWK
    alias JOSE.JWS
    alias JOSE.JWT

    @people [
      %{
        "sub" => "fake-google-1",
        "email" => "ines@example.com",
        "email_verified" => true,
        "name" => "Inês Duarte",
        "picture" => "/icons/icon-192.png"
      },
      %{
        "sub" => "fake-google-2",
        "email" => "tomas@example.com",
        "email_verified" => true,
        "name" => "Tomás Reis"
      }
    ]

    # A new key for each build, so there is none in the repository.
    @key {:rsa, 2048} |> JWK.generate_key() |> JWK.to_map() |> elem(1)

    plug :only_when_in_use
    plug :match
    plug :dispatch

    get "/.well-known/openid-configuration" do
      issuer = config(:base_url)

      json(conn, 200, %{
        issuer: issuer,
        authorization_endpoint: issuer <> "/authorize",
        token_endpoint: issuer <> "/token",
        jwks_uri: issuer <> "/keys",
        token_endpoint_auth_methods_supported: ["client_secret_post"]
      })
    end

    get "/keys" do
      {_, public} = @key |> JWK.from_map() |> JWK.to_public_map()
      json(conn, 200, %{keys: [public]})
    end

    get "/authorize" do
      %{query_params: query} = conn = fetch_query_params(conn)

      if query["client_id"] == config(:client_id) and
           query["redirect_uri"] == config(:redirect_uri) do
        conn
        |> put_resp_header(
          "content-security-policy",
          "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
        )
        |> put_resp_content_type("text/html")
        |> send_resp(200, page(query))
      else
        send_resp(conn, 400, "Unknown client_id or redirect_uri")
      end
    end

    post "/token" do
      params = conn.body_params

      with true <- params["client_id"] == config(:client_id),
           true <- params["client_secret"] == config(:client_secret),
           true <- params["redirect_uri"] == config(:redirect_uri),
           {:ok, %{"person" => person, "nonce" => nonce, "code_challenge" => challenge}} <-
             verify(params["code"]),
           true <- challenge == challenge(params["code_verifier"]) do
        now = System.system_time(:second)

        claims =
          Map.merge(person, %{
            "iss" => config(:base_url),
            "aud" => config(:client_id),
            "iat" => now,
            "exp" => now + 60,
            "nonce" => nonce
          })

        json(conn, 200, %{access_token: "fake", token_type: "Bearer", id_token: sign(claims)})
      else
        _ -> json(conn, 400, %{error: "invalid_grant"})
      end
    end

    match _ do
      send_resp(conn, 404, "Not found")
    end

    @doc """
    The code Google would send back for `person`, after a request with the
    parameters `query`.
    """
    def code(query, person) do
      query |> Map.take(["nonce", "code_challenge"]) |> Map.put("person", person) |> sign()
    end

    # With credentials for the real Google, this one is of no use to anyone.
    defp only_when_in_use(conn, _opts) do
      if String.ends_with?(config(:base_url), "/fake-google") do
        conn
      else
        conn |> send_resp(404, "Not found") |> halt()
      end
    end

    defp page(query) do
      assigns = %{
        people: Enum.map(@people, &{&1, answer(query, code: code(query, &1))}),
        cancel: answer(query, error: "access_denied")
      }

      ~H"""
      <!DOCTYPE html>
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <title>Fake Google</title>
        </head>
        <body>
          <h1>Fake Google</h1>
          <p>For development and tests. Who are you?</p>
          <ul>
            <li :for={{person, href} <- @people}>
              <a href={href}>{person["name"]}</a> {person["email"]}
            </li>
          </ul>
          <p><a href={@cancel}>Cancel</a></p>
        </body>
      </html>
      """
      |> Phoenix.HTML.Safe.to_iodata()
    end

    defp answer(query, params) do
      params = [state: query["state"]] ++ params
      "#{config(:redirect_uri)}?#{URI.encode_query(params)}"
    end

    defp challenge(verifier) when is_binary(verifier),
      do: :sha256 |> :crypto.hash(verifier) |> Base.url_encode64(padding: false)

    defp challenge(_verifier), do: nil

    defp sign(claims) do
      {_, token} =
        @key |> JWK.from_map() |> JWT.sign(%{"alg" => "RS256"}, claims) |> JWS.compact()

      token
    end

    defp verify(code) when is_binary(code) do
      case @key |> JWK.from_map() |> JWT.verify_strict(["RS256"], code) do
        {true, %JWT{fields: fields}, _} -> {:ok, fields}
        _ -> :error
      end
    end

    defp verify(_code), do: :error

    defp config(name), do: :folio |> Application.fetch_env!(:google) |> Keyword.fetch!(name)

    defp json(conn, status, body) do
      conn
      |> put_resp_content_type("application/json")
      |> send_resp(status, Jason.encode!(body))
    end
  end
end
