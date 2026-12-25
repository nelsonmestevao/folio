# Two bookmarks in The Raven, one of them with a name, and 12 more books, so the shelf
# has a full row. Everything goes in as Inês Duarte, who added the two seeded books.
require Ash.Query

ines =
  Folio.Accounts.User
  |> Ash.Query.filter(email == "ines@example.com")
  |> Ash.read_one!(authorize?: false)

raven = Enum.find(Folio.Library.list_books!(), &(&1.title == "The Raven"))

Folio.Annotations.put_bookmark!(%{book_id: raven.id, page: 5}, actor: ines)
Folio.Annotations.put_bookmark!(%{book_id: raven.id, page: 7, name: "Nevermore"}, actor: ines)

# The seeded files again. The same text is on the shelf only once, so each copy gets a
# line of its own at the end.
seeds = "priv/repo/seeds/the-raven"
meta = "#{seeds}/meta.json" |> File.read!() |> Jason.decode!()
text = File.read!("#{seeds}/source.txt")
cloths = ~w(#7c1d25 #1f3b7a #2f5d46 #c08a2e #3d3a36 #8a4b2a)

for n <- 1..12 do
  copy = Path.join(System.tmp_dir!(), "folio-setup-#{n}.txt")
  File.write!(copy, "#{text}\n\nCopy #{n}\n")

  file = &%Plug.Upload{path: &1, filename: Path.basename(&1)}

  {:ok, _book} =
    meta
    |> put_in(["title"], "Harbour Tales #{n}")
    |> put_in(["author"], "Marta Reis")
    |> update_in(
      ["look"],
      &Map.merge(&1, %{
        "cloth" => Enum.at(cloths, rem(n, 6)),
        "ink" => "#efebe2",
        "accent" => "#d9ab5f"
      })
    )
    |> Map.merge(%{
      "pdf" => file.("#{seeds}/book.pdf"),
      "cover" => file.("#{seeds}/cover.jpg"),
      "source" => file.(copy),
      "map" => file.("#{seeds}/map.json")
    })
    |> Folio.Library.upload_book(actor: ines)

  File.rm!(copy)
end
