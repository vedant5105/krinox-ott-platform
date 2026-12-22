const SUPABASE_URL = "https://lqgqoqdvvetsgvrfatdz.supabase.co";
const SUPABASE_KEY = "sb_publishable_Gs-7dQ5_D6rFzh36QIWhUA_eQQXkrlR";

const client = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

const $ = id => document.getElementById(id);

function message(text) {
  $("status").textContent = text;
}

async function getSession() {
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error("Please sign in again.");
  return data.session;
}

async function checkAdmin() {
  const { data: { session }, error } = await client.auth.getSession();

  if (error) throw error;

  if (!session) {
    $("login").classList.remove("hidden");
    $("dashboard").classList.add("hidden");
    return false;
  }

  const { data: profile, error: profileError } = await client
    .from("profiles")
    .select("is_admin")
    .eq("id", session.user.id)
    .maybeSingle();

  if (profileError) throw profileError;

  if (!profile || profile.is_admin !== true) {
    await client.auth.signOut();
    throw new Error("Admin permission not found.");
  }

  $("login").classList.add("hidden");
  $("dashboard").classList.remove("hidden");

  if ($("headerActions")) {
    $("headerActions").classList.remove("hidden");
  }

  return true;
}

async function loadOverview() {
  try {
    message("Loading dashboard...");

    const session = await getSession();

    const response = await fetch("/api/admin/overview", {
      headers: {
        Authorization: `Bearer ${session.access_token}`
      },
      cache: "no-store"
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Dashboard request failed.");
    }

    $("wallet").textContent =
      "$" + Number(data.wallet_balance).toFixed(2);

    $("totalProducts").textContent = data.total_products;
    $("availableProducts").textContent = data.available_products;
    $("outOfStock").textContent = data.out_of_stock;

    if (data.markup_percent !== undefined) {
      $("markupInput").value = data.markup_percent;
    }

    $("syncTime").textContent =
      "Last refreshed: " + new Date(data.synced_at).toLocaleString();

    message("Dashboard updated successfully.");

  } catch (error) {
    message(error.message || "Unable to load dashboard.");
  }
}

// SAVE MARKUP
$("saveMarkupButton").addEventListener("click", async () => {
  const button = $("saveMarkupButton");
  const status = $("markupStatus");
  const markup = Number($("markupInput").value);

  if (!Number.isFinite(markup) || markup < 0 || markup > 100) {
    status.textContent = "Enter a value between 0 and 100.";
    return;
  }

  button.disabled = true;
  status.textContent = "Saving markup...";

  try {
    const session = await getSession();

    const response = await fetch("/api/admin/settings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`
      },
      body: JSON.stringify({
        markup_percent: markup
      })
    });

    const result = await response.json();

    if (!response.ok || result.success !== true) {
      throw new Error(
        result.details || result.error || "Could not save markup."
      );
    }

    $("markupInput").value = result.markup_percent;
    status.textContent =
      "Saved successfully: " + result.markup_percent + "%";

    await loadOverview();

  } catch (error) {
    status.textContent = error.message || "Save failed.";
  } finally {
    button.disabled = false;
  }
});

// REFRESH DASHBOARD
$("refreshButton").addEventListener("click", loadOverview);

if ($("syncButton")) {
  $("syncButton").addEventListener("click", loadOverview);
}

// LOGIN
$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();

  $("loginButton").disabled = true;
  message("Signing in...");

  try {
    const { error } = await client.auth.signInWithPassword({
      email: $("email").value.trim(),
      password: $("password").value
    });

    if (error) throw error;

    if (await checkAdmin()) {
      await loadOverview();
    }

  } catch (error) {
    message(error.message || "Login failed.");
  } finally {
    $("loginButton").disabled = false;
  }
});

// LOGOUT
$("logoutButton").addEventListener("click", async () => {
  await client.auth.signOut();

  $("dashboard").classList.add("hidden");
  $("login").classList.remove("hidden");

  if ($("headerActions")) {
    $("headerActions").classList.add("hidden");
  }

  message("Signed out.");
});

// START
async function start() {
  try {
    if (await checkAdmin()) {
      await loadOverview();
    }
  } catch (error) {
    message(error.message || "Unable to verify admin.");
  }
}

start();
