# Fills the shelf of a new development database. `mix setup` runs it, and so does
#
#     mix run priv/repo/seeds.exs
#
# It is safe to run again: a book that is on the shelf already stays as it is.
#
# The books are by Edgar Allan Poe, and in the public domain. Folio itself made
# each one from its source.txt; meta.json is what the browser sends with it.

alias AshAuthentication.Info
alias AshAuthentication.Strategy

# The first person that the fake Google offers, so you can sign in as the
# uploader (lib/folio_web/fake_google.ex).
{:ok, user} =
  Folio.Accounts.User
  |> Info.strategy!(:google)
  |> Strategy.action(:register, %{
    user_info: %{
      "sub" => "fake-google-1",
      "email" => "ines@example.com",
      "email_verified" => true,
      "name" => "Inês Duarte",
      "picture" => "/icons/icon-192.png"
    },
    oauth_tokens: %{}
  })

for name <- ["the-raven", "tell-tale-heart"] do
  folder = Path.join([__DIR__, "seeds", name])
  file = &%Plug.Upload{path: Path.join(folder, &1), filename: &1}

  book =
    folder
    |> Path.join("meta.json")
    |> File.read!()
    |> Jason.decode!()
    |> Map.merge(%{
      "pdf" => file.("book.pdf"),
      "cover" => file.("cover.jpg"),
      "source" => file.("source.txt"),
      "map" => file.("map.json")
    })

  case Folio.Library.upload_book(book, actor: user) do
    {:ok, book} -> IO.puts("Added #{book.title}")
    {:error, {:already_here, _id}} -> :ok
    {:error, error} -> raise error
  end
end
