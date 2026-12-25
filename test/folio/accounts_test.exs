defmodule Folio.AccountsTest do
  use Folio.DataCase, async: true

  import Folio.Fixtures

  alias Folio.Accounts.Token
  alias Folio.Accounts.User
  alias Folio.Accounts.UserIdentity

  setup do
    %{user: user()}
  end

  test "nobody can list the users, their Google accounts or their tokens", %{user: user} do
    for resource <- [User, UserIdentity, Token], actor <- [nil, user] do
      assert {:error, %Ash.Error.Forbidden{}} = Ash.read(resource, actor: actor)
    end
  end

  test "a token signed with our secret finds its user again", %{user: user} do
    {:ok, jwt, _claims} = AshAuthentication.Jwt.token_for_user(user)

    assert {:ok, %{"sub" => subject}, User} = AshAuthentication.Jwt.verify(jwt, :folio)
    assert {:ok, %{id: id}} = AshAuthentication.subject_to_user(subject, User)
    assert id == user.id
  end

  test "a token signed with another secret is refused", %{user: user} do
    {:ok, jwt, _claims} =
      AshAuthentication.Jwt.token_for_user(user, %{}, signing_secret: "someone else's secret")

    assert AshAuthentication.Jwt.verify(jwt, :folio) == :error
  end

  describe "signing in with Google" do
    test "the first time makes a user" do
      person = google_person(name: "Ada", email: "ada@example.com")
      assert {:ok, user} = register(person)

      assert %{name: "Ada", email: "ada@example.com"} = user
      assert user.avatar_url == person["picture"]
    end

    test "the second time finds the same user, and takes over the new email and name" do
      person = google_person()
      {:ok, first} = register(person)
      {:ok, second} = register(%{person | "email" => "new@example.com", "name" => "New"})

      assert second.id == first.id
      assert %{email: "new@example.com", name: "New"} = reload(second)
    end

    test "another Google account with the same email is another person" do
      person = google_person()
      {:ok, first} = register(person)
      {:ok, second} = register(%{person | "sub" => "someone-else"})

      assert second.id != first.id
    end

    test "an email that Google has not verified is refused, and makes no user" do
      before = count_users()

      for verified <- [false, "false", nil] do
        assert {:error, _} = register(google_person(email_verified: verified))
      end

      assert {:error, _} = register(Map.delete(google_person(), "email_verified"))
      assert count_users() == before
    end

    test "someone whose email is no longer verified is refused" do
      person = google_person()
      {:ok, _} = register(person)

      assert {:error, _} = register(%{person | "email_verified" => false})
    end

    test "Google's own tokens are not kept" do
      {:ok, user} = register(google_person())

      assert [%{access_token: nil, refresh_token: nil}] =
               UserIdentity
               |> Ash.Query.filter(user_id == ^user.id)
               |> Ash.read!(authorize?: false)
    end

    test "two first sign-ins at once don't make two users" do
      person = google_person()
      other = user()
      before = count_users()

      # The other sign-in saves its identity after this one looked for it.
      assert {:error, _} =
               User
               |> Ash.Changeset.new()
               |> Ash.Changeset.set_context(%{private: %{ash_authentication?: true}})
               |> Ash.Changeset.for_create(:register_with_google, %{
                 user_info: person,
                 oauth_tokens: %{}
               })
               |> Ash.Changeset.before_action(fn changeset ->
                 Ash.Seed.seed!(UserIdentity, %{
                   strategy: "google",
                   uid: person["sub"],
                   user_id: other.id
                 })

                 changeset
               end)
               |> Ash.create()

      assert count_users() == before
    end
  end

  defp count_users, do: Ash.count!(User, authorize?: false)
  defp reload(user), do: Ash.get!(User, user.id, authorize?: false)
end
