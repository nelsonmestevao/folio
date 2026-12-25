defmodule FolioWeb.AuthController do
  @moduledoc """
  What happens after Google answers, and signing out.
  """
  use FolioWeb, :controller
  use AshAuthentication.Phoenix.Controller

  alias FolioWeb.ReturnTo

  require Logger

  @impl true
  def success(conn, _activity, user, _token) do
    return_to = ReturnTo.get(conn)

    conn
    |> end_session()
    |> store_in_session(user)
    |> redirect(to: return_to)
  end

  # The person pressed Cancel at Google.
  @impl true
  def failure(conn, _activity, %Assent.CallbackError{error: "access_denied"}) do
    redirect(conn, to: ReturnTo.get(conn))
  end

  def failure(conn, _activity, reason) do
    Logger.warning("Sign-in with Google failed: #{describe(reason)}")

    conn
    |> put_status(:unauthorized)
    |> put_root_layout(false)
    |> render(:failure, return_to: ReturnTo.get(conn), email_refused?: email_refused?(reason))
  end

  @impl true
  def sign_out(conn, _params) do
    conn
    |> end_session()
    |> redirect(to: ~p"/")
  end

  # Revokes the token, so a copy of the cookie stops working too. Then forgets
  # the whole session with its CSRF token, in case someone else put them in this
  # browser.
  defp end_session(conn) do
    conn = clear_session(conn, :folio)
    delete_csrf_token()
    configure_session(conn, renew: true)
  end

  # `FromGoogle` puts its error about the email on `user_info`.
  defp email_refused?(%AshAuthentication.Errors.AuthenticationFailed{
         caused_by: %{errors: errors}
       }),
       do: Enum.any?(errors, &match?(%{field: field} when field in [:user_info, :email], &1))

  defp email_refused?(_reason), do: false

  # Names what went wrong, without the person's details or tokens.
  defp describe(nil), do: "no sign-in was started in this browser"
  defp describe(reason) when is_binary(reason), do: reason
  defp describe(%Assent.CallbackCSRFError{} = error), do: Exception.message(error)
  defp describe(%Assent.CallbackError{error: error}), do: "Google answered #{inspect(error)}"
  defp describe(%{response: %{status: status}}), do: "Google answered with status #{status}"

  defp describe(%AshAuthentication.Errors.AuthenticationFailed{caused_by: %{errors: errors}}),
    do: Enum.map_join(errors, ", ", &describe/1)

  defp describe(%{field: field, message: message}) when is_binary(message),
    do: "#{field}: #{message}"

  defp describe(%module{}), do: inspect(module)
  defp describe(_reason), do: "unknown reason"
end
