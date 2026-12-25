defmodule Folio.Accounts.User.Changes.FromGoogle do
  @moduledoc """
  Fills in a user from what Google says about them, and refuses an email that
  Google has not verified.
  """

  use Ash.Resource.Change

  alias Ash.Changeset

  @impl true
  def change(changeset, _opts, _context) do
    person = Changeset.get_argument(changeset, :user_info) || %{}

    changeset
    |> require_verified_email(person)
    |> Changeset.change_attributes(%{
      email: person["email"],
      name: person["name"],
      avatar_url: person["picture"]
    })
    # Folio never calls Google for someone, so it does not keep their tokens.
    |> Changeset.set_argument(:oauth_tokens, %{})
  end

  defp require_verified_email(changeset, %{"email_verified" => true}), do: changeset

  defp require_verified_email(changeset, _person) do
    Changeset.add_error(changeset,
      field: :user_info,
      message: "Google has not verified this email address"
    )
  end
end
