defmodule Mix.Tasks.WithContainers do
  use Mix.Task

  alias Testcontainers.PostgresContainer

  @shortdoc "Runs a task with docker containers"

  @moduledoc """
  Starts PostgreSQL in a Docker container, points `DATABASE_URL` at it, and
  then runs another Mix task.

      $ mix with_containers test.run

  `mix test` runs this way, so the tests need Docker but no database of your
  own.
  """

  @postgres_image "postgres:19.0-alpine3.24"

  def run([sub_task | sub_task_args]) do
    Enum.each([:tesla, :hackney, :fs, :logger], fn app ->
      {:ok, _} = Application.ensure_all_started(app)
    end)

    # Testcontainers starts before runtime.exs sets the test log level.
    unless System.get_env("LOG_LEVEL"),
      do: Logger.put_application_level(:testcontainers, :warning)

    {:ok, _} = Testcontainers.start()

    start_postgres_container()

    :ok = Mix.Task.run(sub_task, sub_task_args)
  end

  defp start_postgres_container do
    {:ok, container} =
      PostgresContainer.new()
      |> PostgresContainer.with_image(@postgres_image)
      # Testcontainers reuses a running container with the same settings. The
      # name keeps other projects, and other test partitions, out of this one.
      |> PostgresContainer.with_database("folio_test#{System.get_env("MIX_TEST_PARTITION")}")
      |> PostgresContainer.with_reuse(true)
      |> Testcontainers.start_container()

    params = container |> PostgresContainer.connection_parameters() |> Map.new()

    System.put_env(
      "DATABASE_URL",
      "ecto://#{params.username}:#{params.password}@#{params.hostname}:#{params.port}/#{params.database}"
    )
  end
end
