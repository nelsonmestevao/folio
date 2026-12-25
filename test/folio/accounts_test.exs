defmodule Folio.AccountsTest do
  use Folio.DataCase, async: true

  alias Folio.Accounts.Token
  alias Folio.Accounts.User

  setup do
    %{user: Ash.Seed.seed!(User, %{})}
  end

  test "nobody can list the users or their tokens", %{user: user} do
    {:ok, _jwt, _claims} = AshAuthentication.Jwt.token_for_user(user)

    for resource <- [User, Token], actor <- [nil, user] do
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
end
