defmodule Folio.Accounts.User.Changes.RequireIdentity do
  @moduledoc """
  Refuses a sign-in whose user did not get the Google account.

  When someone new signs in twice at the same moment, both sign-ins make a user,
  but the account goes to one of them. The other user could never be signed in to
  again, so this undoes it. Runs after `IdentityChange`, which loads the
  identities.
  """

  use Ash.Resource.Change

  alias Ash.Changeset
  alias Ash.Error.Changes.InvalidArgument

  @impl true
  def change(changeset, _opts, _context) do
    Changeset.after_action(changeset, fn
      _changeset, %{identities: [_ | _]} = user ->
        {:ok, user}

      _changeset, _user ->
        {:error,
         InvalidArgument.exception(
           field: :user_info,
           message: "This Google account is signing in somewhere else at the same moment"
         )}
    end)
  end
end
