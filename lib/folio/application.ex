defmodule Folio.Application do
  # See https://elixir.hexdocs.pm/Application.html
  # for more information on OTP Applications
  @moduledoc false

  use Application

  @impl true
  def start(_type, _args) do
    Folio.Annotations.LogFilter.add()

    children = [
      FolioWeb.Telemetry,
      Folio.Vault,
      Folio.Repo,
      Folio.Dictionaries.Listing,
      {Oban,
       AshOban.config(
         Application.fetch_env!(:folio, :ash_domains),
         Application.fetch_env!(:folio, Oban)
       )},
      {DNSCluster, query: Application.get_env(:folio, :dns_cluster_query) || :ignore},
      {Phoenix.PubSub, name: Folio.PubSub},
      # Start to serve requests
      FolioWeb.Endpoint,
      {AshAuthentication.Supervisor, [otp_app: :folio]}
    ]

    # See https://elixir.hexdocs.pm/Supervisor.html
    # for other strategies and supported options
    opts = [strategy: :one_for_one, name: Folio.Supervisor]
    Supervisor.start_link(children, opts)
  end

  # Tell Phoenix to update the endpoint configuration
  # whenever the application is updated.
  @impl true
  def config_change(changed, _new, removed) do
    FolioWeb.Endpoint.config_change(changed, removed)
    :ok
  end
end
