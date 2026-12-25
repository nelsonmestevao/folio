defmodule Mix.CiAliasTest do
  use ExUnit.Case, async: true

  @workflow Path.expand("../../.github/workflows/ci.yml", __DIR__)

  test "ci.backend runs the commands of the backend job, in order" do
    assert alias_commands(:"ci.backend") == job_commands("backend")
  end

  test "ci.frontend runs the commands of the frontend job, in order" do
    assert alias_commands(:"ci.frontend") == job_commands("frontend")
  end

  test "ci runs both, and both run in the test environment like CI" do
    assert Enum.sort(aliases()[:ci]) == ["ci.backend", "ci.frontend"]

    for task <- [:ci, :"ci.backend", :"ci.frontend"] do
      assert Mix.Project.get!().cli()[:preferred_envs][task] == :test
    end
  end

  test "the third job is the browser tests" do
    assert Enum.sort(Map.keys(jobs())) == ["backend", "e2e", "frontend"]

    # Each machine runs one part. With fewer machines than parts, tests would be
    # left out, and nobody would see it.
    command = List.last(job_commands("e2e"))
    assert command =~ ~r/^MIX_TEST_PARTITION=\S+ matrix\.partition \S+ mix test\.e2e /
    assert [_, parts] = Regex.run(~r/--partitions (\d+)/, command)

    assert jobs()["e2e"]["strategy"]["matrix"]["partition"] ==
             Enum.to_list(1..String.to_integer(parts))

    assert Mix.Project.get!().cli()[:preferred_envs][:"test.e2e"] == :test
  end

  test "CI sets up the bun version that `config :bun` pins" do
    versions =
      for {_name, job} <- jobs(),
          %{"uses" => "oven-sh/setup-bun" <> _} = step <- job["steps"] do
        step["with"]["bun-version"]
      end

    assert versions != [], "no job sets up bun, so this test checks nothing"
    assert Enum.uniq(versions) == [Application.get_env(:bun, :version)]
  end

  defp aliases, do: Mix.Project.config()[:aliases]

  defp alias_commands(name), do: Enum.map(aliases()[name], &as_ci_writes_it/1)

  defp as_ci_writes_it("cmd env MIX_ENV=test " <> command), do: command
  defp as_ci_writes_it("cmd env " <> command), do: command
  defp as_ci_writes_it("bun app " <> args), do: "bun " <> args
  defp as_ci_writes_it("bun assets " <> args), do: "bun #{args} --cwd ../assets"
  defp as_ci_writes_it(task), do: "mix " <> task

  defp env_of(step),
    do: Enum.map_join(step["env"] || %{}, fn {name, value} -> "#{name}=#{value} " end)

  defp jobs, do: YamlElixir.read_from_file!(@workflow)["jobs"]

  # Drops what only CI needs: `< /dev/null`, `2>&1` and `| tee coverage.log`.
  # Puts a step's own `env:` in front, as the aliases do. Leaves out a step with
  # an `if:`, which CI can skip and an alias never does.
  defp job_commands(job) do
    for %{"run" => script} = step <- jobs()[job]["steps"],
        not is_map_key(step, "if"),
        line <- String.split(script, "\n", trim: true),
        command = line |> String.split(~r/ (2>&1|\||<)( |$)/) |> hd() |> String.trim(),
        String.starts_with?(command, ["mix ", "bun "]) do
      env_of(step) <> command
    end
  end
end
