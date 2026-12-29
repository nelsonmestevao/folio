defmodule Folio.Dictionaries.Fetch do
  @moduledoc """
  Downloads the files of a dictionary, one after the other. After a failure the next
  try goes on with those that are missing. After the last one it is marked as failed,
  and somebody can add it again.
  """

  use Oban.Worker,
    queue: :dictionaries,
    max_attempts: 4,
    unique: [period: :infinity, states: [:available, :scheduled, :executing, :retryable]]

  alias Folio.Dictionaries
  alias Folio.Dictionaries.Files
  alias Folio.Dictionaries.Source

  # Bytes between two notes of how far it is
  @step 2_000_000

  @impl true
  def perform(%Oban.Job{args: %{"id" => id}} = job) do
    dictionary = Dictionaries.get_dictionary!(id)

    case fetch(dictionary, Files.parts(dictionary.entry), 0) do
      :ok ->
        Dictionaries.finish_dictionary!(dictionary, authorize?: false)
        :ok

      {:error, reason} ->
        if job.attempt >= job.max_attempts,
          do: Dictionaries.fail_dictionary!(dictionary, authorize?: false)

        {:error, "#{id}: #{reason}"}
    end
  end

  @impl true
  def timeout(_job), do: to_timeout(hour: 1)

  defp fetch(_dictionary, [], _before), do: :ok

  defp fetch(dictionary, [{part, size} | rest], before) do
    path = Files.path(dictionary, part)

    with :ok <- bring(dictionary, part, path, size, before) do
      note(dictionary, before + size)
      fetch(dictionary, rest, before + size)
    end
  end

  defp bring(dictionary, part, path, size, before) do
    if Files.whole?(path, size) do
      :ok
    else
      Process.put(:noted, 0)
      Source.download(dictionary.entry, part, path, size, &note_step(dictionary, before, &1))
    end
  end

  defp note_step(dictionary, before, came) do
    if came - Process.get(:noted) >= @step do
      Process.put(:noted, came)
      note(dictionary, before + came)
    end
  end

  defp note(dictionary, fetched),
    do: Dictionaries.note_progress!(dictionary, fetched, authorize?: false)
end
