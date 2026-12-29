defmodule Folio.Dictionaries.Source do
  @moduledoc """
  The site that the dictionaries come from: the one of the original Folio. The
  server asks no other, whatever the list says.
  """

  alias Folio.Dictionaries.Files

  @host "https://proclus381.github.io/"
  @main @host <> "folio-dictionaries/"

  @doc "Is this a place on the site?"
  def ours?(at), do: is_nil(at) or String.match?(at, ~r"\A#{Regex.escape(@host)}[a-z0-9-]+/\z")

  @doc "The list of all dictionaries, as it stands there."
  def list do
    asked = request(receive_timeout: 15_000, decode_body: false)

    with {:ok, %{status: 200, body: body}} <- Req.get(asked, url: @main <> "index.json"),
         {:ok, %{"dicts" => [_ | _] = dicts}} <- Jason.decode(body) do
      {:ok, dicts}
    else
      {:ok, %{status: status}} -> {:error, "it came with status #{status}"}
      {:ok, _other} -> {:error, "it holds no dictionaries"}
      {:error, error} -> {:error, Exception.message(error)}
    end
  end

  @doc """
  Downloads a part of a dictionary to `path`, a piece at a time. `step` hears how
  many bytes have come. It stops as soon as there are more than `size`.
  """
  # `path` is made of an id and an edition that the list was checked for.
  # sobelow_skip ["Traversal.FileModule"]
  def download(entry, part, path, size, step) do
    url = "#{entry["at"] || @main}#{entry["id"]}/#{Files.name(part)}?v=#{entry["v"]}"
    unfinished = path <> ".part"
    File.mkdir_p!(Path.dirname(path))

    result =
      File.open!(unfinished, [:write, :binary, :raw], fn file ->
        # (as it is: the words are gzip, and the browser unpacks them)
        [raw: true, compressed: false, into: &keep(&1, &2, file, size, step)]
        |> request()
        |> Req.get(url: url)
      end)

    with {:ok, %{status: 200}} <- result,
         true <- Files.whole?(unfinished, size) do
      File.rename!(unfinished, path)
      :ok
    else
      wrong ->
        File.rm(unfinished)
        {:error, reason(wrong)}
    end
  end

  defp keep({:data, data}, {request, response}, file, size, step) do
    came = Req.Response.get_private(response, :came, 0) + byte_size(data)

    if response.status == 200 and came <= size do
      :ok = :file.write(file, data)
      step.(came)
      {:cont, {request, Req.Response.put_private(response, :came, came)}}
    else
      {:halt, {request, response}}
    end
  end

  defp reason({:ok, %{status: status}}), do: "it came with status #{status}"
  defp reason({:error, error}), do: Exception.message(error)
  defp reason(false), do: "its size is not the one in the list"

  # Oban and the next look at the list try again
  defp request(options) do
    [retry: false, redirect: false]
    |> Keyword.merge(options)
    |> Keyword.merge(Application.get_env(:folio, __MODULE__, []))
    |> Req.new()
  end
end
