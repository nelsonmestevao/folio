defmodule Folio.Library.Book.Validations.Files do
  @moduledoc """
  Refuses a file that is too large, or doesn't begin as its kind does. A file's
  name and type say nothing: the uploader picks them.
  """

  use Ash.Resource.Validation

  alias Folio.Library.BookFile

  @impl true
  def validate(changeset, _opts, _context) do
    errors =
      for name <- BookFile.names(),
          file = Ash.Changeset.get_argument(changeset, name),
          {:ok, path} = Ash.Type.File.path(file),
          {:error, message} <- [BookFile.check(name, path)] do
        Ash.Error.Changes.InvalidArgument.exception(field: name, message: message)
      end

    if errors == [], do: :ok, else: {:error, errors}
  end
end
