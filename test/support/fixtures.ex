defmodule Folio.Fixtures do
  @moduledoc """
  Records for tests.
  """

  alias AshAuthentication.Info
  alias AshAuthentication.Strategy
  alias Folio.Accounts.User

  @doc """
  A person who has signed in once. `attrs` change what Google says about them:
  `:sub`, `:email`, `:email_verified`, `:name` and `:picture`.
  """
  def user(attrs \\ %{}) do
    {:ok, user} = attrs |> google_person() |> register()
    user
  end

  @doc "Signs a person in as Google describes them, without the browser's part."
  def register(person) do
    User
    |> Info.strategy!(:google)
    |> Strategy.action(:register, %{user_info: person, oauth_tokens: %{"access_token" => "x"}})
  end

  @doc "What Google says about a person, with a `sub` of their own."
  def google_person(attrs \\ %{}) do
    n = System.unique_integer([:positive])

    Map.merge(
      %{
        "sub" => "google-#{n}",
        "email" => "reader-#{n}@example.com",
        "email_verified" => true,
        "name" => "Reader #{n}",
        "picture" => "https://example.com/#{n}.png"
      },
      Map.new(attrs, fn {key, value} -> {to_string(key), value} end)
    )
  end
end
