# The hook decides when to run. The same mix precommit alias serves everyone.
defmodule PrecommitHook do
  def run(%{"session_id" => session, "hook_event_name" => event} = input) do
    File.cd!(System.fetch_env!("CLAUDE_PROJECT_DIR"))
    File.mkdir_p!("tmp/claude-check")
    path = Path.join("tmp/claude-check", Path.basename(session))

    case event do
      "UserPromptSubmit" ->
        save(path, 0)

      "PostToolUse" ->
        # A compound shell command can also match the Bash filter.
        tool = input["tool_input"]
        if tool["command"] == "mix precommit" && !tool["run_in_background"], do: save(path, 0)

      "Stop" ->
        check(path)
    end
  end

  defp save(path, retries), do: File.write!(path, JSON.encode!([snapshot(), retries]))

  defp check(path) do
    with {:ok, data} <- File.read(path),
         {:ok, [before, retries]} <- JSON.decode(data),
         true <- is_nil(before) or before != snapshot() do
      {output, status} = System.cmd("mix", ["precommit"], stderr_to_stdout: true)

      # Formatting can change files even on failure. Retry only after another edit.
      save(path, retries + 1)
      if status != 0, do: report(output, retries)
    end
  end

  defp report(_output, retries) when retries >= 3 do
    IO.puts(JSON.encode!(%{systemMessage: "mix precommit still fails after three retries."}))
  end

  defp report(output, _retries) do
    tail = output |> String.split("\n") |> Enum.take(-40) |> Enum.join("\n")
    IO.puts(:stderr, "mix precommit failed. Fix failures caused by this turn's edits.\n#{tail}")
    System.halt(2)
  end

  # Compare file names and contents so staging or committing doesn't trigger a rerun.
  defp snapshot do
    {paths, 0} = System.cmd("git", ~w(ls-files --cached --others --exclude-standard -z))

    paths
    |> String.split(<<0>>, trim: true)
    |> Enum.sort()
    |> Enum.flat_map(&entry/1)
    |> :erlang.term_to_binary()
    |> then(&:crypto.hash(:sha256, &1))
    |> Base.encode16()
  rescue
    _ -> nil
  end

  defp entry(path) do
    case File.lstat(path) do
      {:ok, %{type: :regular, mode: mode}} ->
        [{path, mode, :crypto.hash(:sha256, File.read!(path))}]

      {:ok, %{type: :symlink}} ->
        [{path, :symlink, File.read_link!(path)}]

      {:error, :enoent} ->
        []
    end
  end
end

IO.read(:stdio, :eof) |> JSON.decode!() |> PrecommitHook.run()
