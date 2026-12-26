defmodule Folio.Fixtures do
  @moduledoc """
  Records for tests.
  """

  alias AshAuthentication.Info
  alias AshAuthentication.Strategy
  alias Folio.Accounts.User

  @jpeg <<0xFF, 0xD8, 0xFF, 0xE0>> <> "a picture"

  @doc "A book on the shelf, uploaded by `user`. `attrs` go to `book_meta/1`."
  def book(user, attrs \\ %{}) do
    {:ok, book} =
      attrs
      |> book_meta()
      |> Map.put_new_lazy(:pdf, &pdf/0)
      |> Map.put_new_lazy(:cover, fn -> file(@jpeg) end)
      |> Folio.Library.upload_book(actor: user)

    book
  end

  @doc """
  A PDF like no other. The same file is on the shelf only once, so two tests that
  add the same one at the same time wait for each other.
  """
  def pdf, do: file("%PDF-1.7 #{System.unique_integer([:positive])}")

  @doc """
  Puts a book on the shelf that can be opened: `lamps.pdf`, made into a file
  like no other.
  """
  def real_book(user, attrs \\ %{}) do
    book(
      user,
      Map.merge(%{pdf: real_pdf(), pages: 12, aspect: 360 / 540, cut: 1}, Map.new(attrs))
    )
  end

  defp real_pdf do
    bytes = File.read!(Path.expand("fixtures/lamps.pdf", __DIR__))
    file("#{bytes}\n% #{System.unique_integer([:positive])}\n")
  end

  @doc "What the browser finds out about a PDF."
  def book_meta(attrs \\ %{}) do
    Map.merge(
      %{
        title: "The Lamps",
        author: "A. Keeper",
        pages: 12,
        aspect: 0.7,
        page_w: 420.0,
        page_h: 600,
        file_name: "lamps.pdf",
        outline: [%{title: "One", page: 1, depth: 0}, %{title: "Nowhere", page: nil, depth: 1}],
        look: book_look(),
        cover_v: 2,
        cut: 3
      },
      Map.new(attrs)
    )
  end

  @doc "How a book is bound, as `chooseLook` in the engine picks it."
  def book_look(attrs \\ %{}) do
    Map.merge(
      %{
        cloth: "#7c1d25",
        ink: "#efebe2",
        accent: "#d9ab5f",
        spine_style: "serif",
        type: 2,
        motif: "rings",
        cover_mode: "cloth",
        material: "cloth"
      },
      Map.new(attrs)
    )
  end

  @doc "A typed note, as `app/engine/typed.ts` makes it. With `paper` it is a post-it."
  def typed(attrs \\ %{}) do
    Map.merge(
      %{
        "tool" => "type",
        "c" => [24, 23, 22],
        "w" => 0.0162,
        "pts" => [0.02, 0.3, 0.13, 0.33],
        "t" => "See p. 12"
      },
      attrs
    )
  end

  @doc "A line under words, as `app/engine/typed.ts` makes it."
  def line(attrs \\ %{}) do
    Map.merge(
      %{
        "tool" => "under",
        "c" => [255, 186, 104],
        "w" => 0,
        "pts" => [0.1, 0.2, 0.5, 0.22],
        "anchor" => [[0, 0.1, 0.2, 0.5, 0.22, false]]
      },
      attrs
    )
  end

  @doc "A stroke of the pen, as `makeStroke` in `app/engine/ink.ts` makes it."
  def stroke(attrs \\ %{}) do
    Map.merge(
      %{
        "tool" => "pen",
        "c" => [30, 28, 52],
        "a" => 0.96,
        "w" => 0.00234,
        "tip" => "round",
        "pts" => [0.1234, 0.5, 0.125, 0.5012],
        "wf" => [1, 0.93]
      },
      attrs
    )
  end

  @doc "A temporary file with `bytes` in it, as an upload gives us."
  def file(bytes) do
    path = Plug.Upload.random_file!("fixture")
    File.write!(path, bytes)
    %Plug.Upload{path: path, filename: "whatever.exe", content_type: "text/html"}
  end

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
        "picture" => "/icons/icon-192.png?#{n}"
      },
      Map.new(attrs, fn {key, value} -> {to_string(key), value} end)
    )
  end
end
